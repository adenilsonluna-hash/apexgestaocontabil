import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Loader2,
  LogOut,
  MessageSquare,
  Plus,
  QrCode,
  RefreshCw,
  Send,
  Server,
  Smartphone,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import type {
  CrmWhatsappLine,
  CrmWhatsappLineCategory,
  WhatsappConnectionMode,
  WhatsappConnectionStatus,
} from '../../types/crmApex';
import {
  formatWhatsappPhoneDisplay,
  WHATSAPP_LINE_CATEGORY_LABELS,
} from '../../utils/crmWhatsappMulti';
import { uid } from '../../utils/format';
import { useConfirmAction } from '../ConfirmDialogContext';

export interface WhatsappBridgeClientSnapshot {
  accountId?: string;
  mode: WhatsappConnectionMode;
  status: WhatsappConnectionStatus;
  qrDataUrl: string | null;
  qrUpdatedAtIso: string | null;
  profileName: string;
  phoneNumber: string;
  connectedAtIso: string | null;
  lastError: string | null;
  evolutionBaseUrl: string;
  evolutionInstance: string;
  contactsCount?: number;
  serverSentCount?: number;
  serverReceivedTodayCount?: number;
  lastCheckedAtIso?: string | null;
}

export function resolveWhatsappSessionAccountId(line: CrmWhatsappLine): string {
  return line.isPrimary ? 'default' : line.id;
}

interface CrmWhatsappConnectViewProps {
  bridge: WhatsappBridgeClientSnapshot;
  sessions?: WhatsappBridgeClientSnapshot[];
  lines?: CrmWhatsappLine[];
  onUpdateLines?: (updater: (prev: CrmWhatsappLine[]) => CrmWhatsappLine[]) => void;
  onRefreshStatus: (accountId?: string) => Promise<void>;
  onBridgeUpdated: (
    snapshot: WhatsappBridgeClientSnapshot,
    allSessions?: WhatsappBridgeClientSnapshot[],
  ) => void;
  onSyncWhatsappContacts: (accountId?: string) => Promise<void>;
  onOpenConversations: () => void;
  onNotify: (msg: string, isOk?: boolean) => void;
}

export const CrmWhatsappConnectView: React.FC<CrmWhatsappConnectViewProps> = ({
  bridge,
  sessions = [],
  lines = [],
  onUpdateLines,
  onRefreshStatus,
  onBridgeUpdated,
  onSyncWhatsappContacts,
  onOpenConversations,
  onNotify,
}) => {
  const { confirmDelete } = useConfirmAction();
  const effectiveLines = useMemo<CrmWhatsappLine[]>(() => {
    if (lines.length > 0) return lines;
    return [
      {
        id: 'wa-line-primary',
        label: 'WhatsApp Principal',
        phoneNumber: bridge.phoneNumber || '',
        role: 'misto',
        category: 'atendimento',
        department: 'Atendimento Geral',
        active: true,
        isPrimary: true,
      },
    ];
  }, [lines, bridge.phoneNumber]);

  const [selectedLineId, setSelectedLineId] = useState<string>(effectiveLines[0]?.id || '');

  useEffect(() => {
    if (!effectiveLines.some((l) => l.id === selectedLineId) && effectiveLines[0]) {
      setSelectedLineId(effectiveLines[0].id);
    }
  }, [effectiveLines, selectedLineId]);

  const activeLine =
    effectiveLines.find((l) => l.id === selectedLineId) || effectiveLines[0];
  const activeAccountId = activeLine ? resolveWhatsappSessionAccountId(activeLine) : 'default';

  const getSessionForLine = (line: CrmWhatsappLine): WhatsappBridgeClientSnapshot => {
    const accId = resolveWhatsappSessionAccountId(line);
    const matched = sessions.find((s) => (s.accountId || 'default') === accId);
    if (matched) return matched;
    if (accId === 'default' && (!bridge.accountId || bridge.accountId === 'default')) {
      return { ...bridge, accountId: 'default' };
    }
    return {
      accountId: accId,
      mode: line.mode || 'baileys',
      status: 'disconnected',
      qrDataUrl: null,
      qrUpdatedAtIso: null,
      profileName: line.profileName || '',
      phoneNumber: line.phoneNumber || '',
      connectedAtIso: line.connectedAtIso || null,
      lastError: null,
      evolutionBaseUrl: line.evolutionBaseUrl || '',
      evolutionInstance: line.evolutionInstance || '',
      contactsCount: 0,
      serverSentCount: 0,
      serverReceivedTodayCount: 0,
      lastCheckedAtIso: null,
    };
  };

  const activeSession = activeLine ? getSessionForLine(activeLine) : bridge;

  const connectedAccountsCount = useMemo(
    () => effectiveLines.filter((l) => getSessionForLine(l).status === 'connected').length,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [effectiveLines, sessions, bridge],
  );

  const [selectedMode, setSelectedMode] = useState<WhatsappConnectionMode>(
    activeSession.mode || 'baileys',
  );
  const [connecting, setConnecting] = useState(false);
  const [disconnecting, setDisconnecting] = useState(false);
  const [syncingContacts, setSyncingContacts] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);

  // Add new WhatsApp account form
  const [showAddAccount, setShowAddAccount] = useState(false);
  const [newAccLabel, setNewAccLabel] = useState('');
  const [newAccDept, setNewAccDept] = useState('');
  const [newAccCategory, setNewAccCategory] = useState<CrmWhatsappLineCategory>('atendimento');
  const [newAccError, setNewAccError] = useState('');

  // Evolution API optional fields (synced per active account)
  const [evoBaseUrl, setEvoBaseUrl] = useState(activeSession.evolutionBaseUrl || '');
  const [evoInstance, setEvoInstance] = useState(activeSession.evolutionInstance || '');
  const [evoApiKey, setEvoApiKey] = useState('');

  useEffect(() => {
    setSelectedMode(activeSession.mode || 'baileys');
    setEvoBaseUrl(activeSession.evolutionBaseUrl || activeLine?.evolutionBaseUrl || '');
    setEvoInstance(activeSession.evolutionInstance || activeLine?.evolutionInstance || '');
    setEvoApiKey('');
    setLocalError(null);
    setTestResult(null);
  }, [activeAccountId, activeLine?.evolutionBaseUrl, activeLine?.evolutionInstance, activeSession.mode, activeSession.evolutionBaseUrl, activeSession.evolutionInstance]);

  // Test message form (active when connected)
  const [testPhone, setTestPhone] = useState('');
  const [testMessage, setTestMessage] = useState(
    'Olá! Mensagem de teste enviada pelo CRM APEX.',
  );
  const [sendingTest, setSendingTest] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; text: string } | null>(null);

  // Poll every 2.5s while any session is connecting or waiting for QR scan
  useEffect(() => {
    const anyPending =
      activeSession.status === 'connecting' ||
      activeSession.status === 'qr_ready' ||
      sessions.some((s) => s.status === 'connecting' || s.status === 'qr_ready');
    if (!anyPending) return;
    const timer = window.setInterval(() => {
      onRefreshStatus(activeAccountId).catch(() => {});
    }, 2500);
    return () => window.clearInterval(timer);
  }, [activeSession.status, sessions, activeAccountId, onRefreshStatus]);

  const handleAddAccount = (e: React.FormEvent) => {
    e.preventDefault();
    const label = newAccLabel.trim();
    if (!label) {
      setNewAccError('Informe um nome para identificar este WhatsApp (ex: WhatsApp Fiscal).');
      return;
    }
    const created: CrmWhatsappLine = {
      id: `wa-acc-${uid()}`,
      label,
      phoneNumber: '',
      role: 'misto',
      category: newAccCategory,
      department: newAccDept.trim() || WHATSAPP_LINE_CATEGORY_LABELS[newAccCategory].label,
      attendantName: 'Equipe Disponível',
      attendantStatus: 'disponivel',
      connectionStatus: 'disconnected',
      maxConcurrentChats: 10,
      lastHeartbeatIso: new Date().toISOString(),
      active: true,
      isPrimary: false,
      mode: 'baileys',
    };
    onUpdateLines?.((prev) => [...prev, created]);
    setSelectedLineId(created.id);
    setNewAccLabel('');
    setNewAccDept('');
    setNewAccCategory('atendimento');
    setNewAccError('');
    setShowAddAccount(false);
    onNotify(`Conta "${created.label}" adicionada. Clique em "Gerar QR Code" para logar este WhatsApp.`);
  };

  const handleRemoveAccount = async (line: CrmWhatsappLine) => {
    if (line.isPrimary || effectiveLines.length <= 1) {
      onNotify('A conta principal do WhatsApp não pode ser removida.', false);
      return;
    }
    const ok = await confirmDelete({
      entityLabel: 'conta de WhatsApp',
      itemName: line.label,
      extraWarning: 'A sessão pareada no servidor também será desconectada.',
    });
    if (!ok) return;
    const accId = resolveWhatsappSessionAccountId(line);
    try {
      const res = await fetch('/api/crm-apex/whatsapp/remove-session', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'apex-ui',
        },
        body: JSON.stringify({ accountId: accId }),
      });
      const data = await res.json().catch(() => null);
      if (data?.whatsapp) {
        onBridgeUpdated(data.whatsapp, Array.isArray(data.sessions) ? data.sessions : undefined);
      }
    } catch {
      // Remove line locally even if server had no live socket yet
    }
    onUpdateLines?.((prev) => prev.filter((l) => l.id !== line.id));
    if (selectedLineId === line.id) {
      const fallback = effectiveLines.find((l) => l.id !== line.id);
      if (fallback) setSelectedLineId(fallback.id);
    }
    onNotify(`WhatsApp "${line.label}" removido.`);
  };

  const handleGenerateQr = async (forceReset = false) => {
    setConnecting(true);
    setLocalError(null);
    setTestResult(null);
    try {
      const payload =
        selectedMode === 'evolution'
          ? {
              mode: 'evolution',
              accountId: activeAccountId,
              baseUrl: evoBaseUrl.trim(),
              instanceName: evoInstance.trim(),
              apiKey: evoApiKey.trim(),
            }
          : {
              mode: 'baileys',
              accountId: activeAccountId,
              forceReset,
            };

      const res = await fetch('/api/crm-apex/whatsapp/connect', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'apex-ui',
        },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (data?.whatsapp) {
        onBridgeUpdated(data.whatsapp, Array.isArray(data.sessions) ? data.sessions : undefined);
      }
      if (!res.ok || !data?.ok) {
        const msg =
          data?.error || data?.whatsapp?.lastError || 'Não foi possível gerar o QR Code.';
        setLocalError(msg);
        onNotify(msg, false);
        return;
      }
      if (selectedMode === 'evolution' && activeLine) {
        onUpdateLines?.((prev) =>
          prev.map((l) =>
            l.id === activeLine.id
              ? {
                  ...l,
                  mode: 'evolution',
                  evolutionBaseUrl: evoBaseUrl.trim(),
                  evolutionInstance: evoInstance.trim(),
                }
              : l,
          ),
        );
      }
      if (data.whatsapp?.status === 'connected') {
        onNotify(`${activeLine?.label || 'WhatsApp'} conectado com sucesso!`);
      } else if (data.whatsapp?.status === 'qr_ready') {
        onNotify(
          `QR Code pronto para ${activeLine?.label || 'WhatsApp'}! Escaneie com o celular.`,
        );
      } else if (data.whatsapp?.lastError) {
        setLocalError(data.whatsapp.lastError);
      }
    } catch {
      setLocalError('Erro de comunicação com o servidor ao solicitar o QR Code.');
      onNotify('Falha ao solicitar QR Code do WhatsApp.', false);
    } finally {
      setConnecting(false);
    }
  };

  const handleDisconnect = async () => {
    setDisconnecting(true);
    setLocalError(null);
    setTestResult(null);
    try {
      const res = await fetch('/api/crm-apex/whatsapp/disconnect', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'apex-ui',
        },
        body: JSON.stringify({ accountId: activeAccountId }),
      });
      const data = await res.json();
      if (data?.whatsapp) {
        onBridgeUpdated(data.whatsapp, Array.isArray(data.sessions) ? data.sessions : undefined);
      }
      if (activeLine) {
        onUpdateLines?.((prev) =>
          prev.map((l) =>
            l.id === activeLine.id
              ? { ...l, connectionStatus: 'disconnected' }
              : l,
          ),
        );
      }
      onNotify(`Sessão de "${activeLine?.label || 'WhatsApp'}" desconectada.`);
    } catch {
      onNotify('Não foi possível desconectar a sessão.', false);
    } finally {
      setDisconnecting(false);
    }
  };

  const handleSyncContactsClick = async () => {
    setSyncingContacts(true);
    try {
      await onSyncWhatsappContacts(activeAccountId);
    } finally {
      setSyncingContacts(false);
    }
  };

  const handleSendTest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!testPhone.trim() || !testMessage.trim()) return;
    setSendingTest(true);
    setTestResult(null);
    try {
      const res = await fetch('/api/crm-apex/whatsapp/send', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'apex-ui',
        },
        body: JSON.stringify({
          phone: testPhone.trim(),
          text: testMessage.trim(),
          accountId: activeAccountId,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data?.ok) {
        const errMsg = data?.error || 'Não foi possível enviar a mensagem de teste.';
        setTestResult({ ok: false, text: errMsg });
        onNotify(errMsg, false);
        return;
      }
      const dest = data.resolvedJid ? data.resolvedJid.split('@')[0] : testPhone.trim();
      setTestResult({
        ok: true,
        text: `Entregue por "${activeLine?.label}" para ${dest} com confirmação do servidor.`,
      });
      onNotify(`Mensagem de teste enviada por ${activeLine?.label || 'WhatsApp'}!`);
      setTestMessage('');
    } catch {
      setTestResult({ ok: false, text: 'Erro de comunicação ao enviar mensagem de teste.' });
      onNotify('Erro ao enviar mensagem de teste.', false);
    } finally {
      setSendingTest(false);
    }
  };

  const activeError = localError || activeSession.lastError;
  const isConnected = activeSession.status === 'connected';
  const isQrReady = activeSession.status === 'qr_ready' && Boolean(activeSession.qrDataUrl);
  const isWaiting = connecting || activeSession.status === 'connecting';

  const statusText = isConnected
    ? 'Conectado'
    : isQrReady
      ? 'Aguardando leitura do QR Code'
      : isWaiting
        ? 'Conectando ao WhatsApp...'
        : activeSession.status === 'error'
          ? 'Falha na conexão'
          : 'Desconectado';

  return (
    <div className="max-w-6xl space-y-5" data-testid="crm-whatsapp-qr-view">
      {/* Multi-WhatsApp Account Selector Strip */}
      <section
        className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111A2E] overflow-hidden"
        data-testid="wa-multi-accounts-panel"
      >
        <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#0E1729] flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <Smartphone className="h-4 w-4 text-teal-600 dark:text-teal-400 shrink-0" />
              <h3 className="font-extrabold text-slate-900 dark:text-slate-100">
                Contas WhatsApp Conectáveis no CRM
              </h3>
              <span className="text-slate-400" aria-hidden="true">·</span>
              <span
                className="font-mono-num font-bold text-teal-700 dark:text-teal-300"
                data-testid="wa-accounts-summary-count"
              >
                {connectedAccountsCount} de {effectiveLines.length} logado(s)
              </span>
            </div>
            <p className="text-[11px] text-slate-600 dark:text-slate-400 mt-0.5">
              Você pode logar quantos WhatsApps quiser simultaneamente — cada conta tem sessão, QR Code e contatos próprios.
            </p>
          </div>

          {onUpdateLines && (
            <button
              type="button"
              onClick={() => setShowAddAccount((v) => !v)}
              data-testid="wa-add-account-toggle-btn"
              className="inline-flex items-center gap-1.5 rounded-lg bg-teal-600 dark:bg-teal-500 px-3 py-1.5 text-xs font-extrabold text-white dark:text-slate-950 hover:bg-teal-700 dark:hover:bg-teal-400 transition cursor-pointer whitespace-nowrap"
            >
              {showAddAccount ? <X className="h-3.5 w-3.5" /> : <Plus className="h-3.5 w-3.5" />}
              <span>{showAddAccount ? 'Fechar' : 'Adicionar outro WhatsApp'}</span>
            </button>
          )}
        </div>

        {/* Inline Add New WhatsApp Account Form */}
        {showAddAccount && onUpdateLines && (
          <form
            onSubmit={handleAddAccount}
            data-testid="wa-add-account-form"
            className="px-4 py-3.5 border-b border-slate-200 dark:border-slate-800 bg-teal-50/40 dark:bg-teal-950/20 space-y-3"
          >
            <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end">
              <label className="sm:col-span-4 block text-[11px] font-semibold text-slate-700 dark:text-slate-200">
                Nome da conta WhatsApp
                <input
                  type="text"
                  value={newAccLabel}
                  onChange={(e) => {
                    setNewAccLabel(e.target.value);
                    setNewAccError('');
                  }}
                  data-testid="wa-add-account-label-input"
                  placeholder="Ex: WhatsApp Comercial, WhatsApp Fiscal..."
                  className="mt-1 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0B1120] px-3 py-2 text-xs text-slate-900 dark:text-slate-100 focus:border-teal-500 focus:outline-none"
                />
              </label>

              <label className="sm:col-span-3 block text-[11px] font-semibold text-slate-700 dark:text-slate-200">
                Setor (Opcional)
                <input
                  type="text"
                  value={newAccDept}
                  onChange={(e) => setNewAccDept(e.target.value)}
                  data-testid="wa-add-account-dept-input"
                  placeholder="Ex: Financeiro, Fiscal, Vendas"
                  className="mt-1 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0B1120] px-3 py-2 text-xs text-slate-900 dark:text-slate-100 focus:border-teal-500 focus:outline-none"
                />
              </label>

              <label className="sm:col-span-3 block text-[11px] font-semibold text-slate-700 dark:text-slate-200">
                Categoria
                <select
                  value={newAccCategory}
                  onChange={(e) => setNewAccCategory(e.target.value as CrmWhatsappLineCategory)}
                  className="mt-1 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0B1120] px-2.5 py-2 text-xs text-slate-900 dark:text-slate-100 focus:border-teal-500 focus:outline-none cursor-pointer"
                >
                  <option value="atendimento">Atendimento</option>
                  <option value="suporte_financeiro">Suporte / Financeiro</option>
                </select>
              </label>

              <div className="sm:col-span-2">
                <button
                  type="submit"
                  data-testid="wa-add-account-submit-btn"
                  className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg bg-slate-900 dark:bg-teal-500 px-3 py-2 text-xs font-extrabold text-white dark:text-slate-950 hover:bg-slate-800 dark:hover:bg-teal-400 transition cursor-pointer whitespace-nowrap"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Criar conta</span>
                </button>
              </div>
            </div>
            {newAccError && (
              <p className="text-xs font-semibold text-rose-600 dark:text-rose-300" role="alert">
                {newAccError}
              </p>
            )}
          </form>
        )}

        {/* Accounts Grid */}
        <div className="p-3 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
          {effectiveLines.map((line) => {
            const sess = getSessionForLine(line);
            const selected = line.id === activeLine?.id;
            const liveConnected = sess.status === 'connected';
            const liveQr = sess.status === 'qr_ready';
            const liveConnecting = sess.status === 'connecting';
            const displayPhone =
              sess.phoneNumber ||
              (line.phoneNumber ? formatWhatsappPhoneDisplay(line.phoneNumber) : 'Aguardando login');

            return (
              <div
                key={line.id}
                data-testid={`wa-account-card-${line.id}`}
                className={`rounded-xl border transition flex items-start justify-between gap-2 p-3 ${
                  selected
                    ? 'border-teal-500 dark:border-teal-400 bg-teal-50/50 dark:bg-teal-500/10'
                    : 'border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-[#0B1120] hover:border-slate-300 dark:hover:border-slate-700'
                }`}
              >
                <button
                  type="button"
                  onClick={() => setSelectedLineId(line.id)}
                  className="flex-1 min-w-0 text-left cursor-pointer"
                >
                  <div className="flex items-center gap-1.5">
                    <span
                      className={`h-2 w-2 rounded-full shrink-0 ${
                        liveConnected
                          ? 'bg-emerald-500'
                          : liveQr || liveConnecting
                            ? 'bg-amber-400 animate-pulse'
                            : 'bg-slate-400 dark:bg-slate-600'
                      }`}
                      aria-hidden="true"
                    />
                    <span className="truncate text-xs font-extrabold text-slate-900 dark:text-slate-100">
                      {line.label}
                    </span>
                  </div>
                  <div className="mt-1 truncate font-mono-num text-[11px] font-semibold text-teal-700 dark:text-teal-300">
                    {displayPhone}
                  </div>
                  <div className="mt-0.5 truncate text-[11px] text-slate-600 dark:text-slate-400">
                    {liveConnected
                      ? 'Conectado'
                      : liveQr
                        ? 'QR pronto'
                        : liveConnecting
                          ? 'Conectando...'
                          : 'Desconectado'}
                    {line.department ? ` · ${line.department}` : ''}
                    {line.isPrimary ? ' · Principal' : ''}
                  </div>
                </button>

                {!line.isPrimary && onUpdateLines && (
                  <button
                    type="button"
                    onClick={() => void handleRemoveAccount(line)}
                    aria-label={`Remover ${line.label}`}
                    title="Remover conta WhatsApp"
                    className="rounded-lg p-1.5 text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 transition cursor-pointer shrink-0"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            );
          })}
        </div>
      </section>

      {/* Mode Switcher for Selected Account */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111A2E] px-4 py-3">
        <div className="flex flex-wrap items-center gap-3 text-xs">
          <span
            className="font-extrabold text-slate-900 dark:text-slate-100"
            data-testid="wa-active-account-title"
          >
            {activeLine?.label || 'WhatsApp'}
          </span>
          <span className="text-slate-400" aria-hidden="true">·</span>
          <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B1120] p-0.5">
            <button
              type="button"
              onClick={() => {
                setSelectedMode('baileys');
                setLocalError(null);
              }}
              data-testid="wa-mode-baileys"
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-bold transition cursor-pointer whitespace-nowrap ${
                selectedMode === 'baileys'
                  ? 'bg-teal-600 dark:bg-teal-500 text-white dark:text-slate-950'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              <QrCode className="h-3.5 w-3.5" />
              <span>QR Code Direto</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setSelectedMode('evolution');
                setLocalError(null);
              }}
              data-testid="wa-mode-evolution"
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-bold transition cursor-pointer whitespace-nowrap ${
                selectedMode === 'evolution'
                  ? 'bg-teal-600 dark:bg-teal-500 text-white dark:text-slate-950'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              <Server className="h-3.5 w-3.5" />
              <span>Evolution API</span>
            </button>
          </div>
        </div>

        <div className="flex items-center gap-3 text-xs font-bold" data-testid="wa-connection-status-label">
          <div>
            <span className="text-slate-600 dark:text-slate-300">Status: </span>
            <span
              className={
                isConnected
                  ? 'text-teal-600 dark:text-teal-400'
                  : isQrReady
                    ? 'text-amber-600 dark:text-amber-300'
                    : activeSession.status === 'error'
                      ? 'text-rose-600 dark:text-rose-300'
                      : 'text-slate-600 dark:text-slate-300'
              }
            >
              {statusText}
            </span>
          </div>
          <button
            type="button"
            onClick={() => {
              void onRefreshStatus(activeAccountId);
            }}
            title="Atualizar status das contas WhatsApp"
            aria-label="Atualizar status das contas WhatsApp"
            className="rounded-md border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B1120] p-1.5 text-slate-600 dark:text-slate-300 hover:border-teal-500 dark:hover:border-teal-400 hover:text-slate-900 dark:hover:text-slate-100 transition cursor-pointer"
          >
            <RefreshCw className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Main 2-Column QR Pairing Studio for Selected Account */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Left: QR Code Frame & Controls */}
        <div className="lg:col-span-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111A2E] p-5 flex flex-col items-center text-center space-y-4">
          {isConnected ? (
            <div className="w-full py-4 space-y-4" data-testid="wa-connected-card">
              <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-teal-50 dark:bg-teal-500/20 border border-teal-300 dark:border-teal-500/50 text-teal-600 dark:text-teal-400">
                <CheckCircle2 className="h-8 w-8" />
              </div>
              <div className="space-y-1">
                <h3 className="text-base font-extrabold text-slate-900 dark:text-slate-100">
                  {activeLine?.label || 'WhatsApp Conectado'}
                </h3>
                <p className="text-xs text-slate-600 dark:text-slate-300">
                  {activeSession.profileName || 'Sessão ativa'}
                </p>
                {activeSession.phoneNumber && (
                  <p className="font-mono-num text-sm font-bold text-teal-600 dark:text-teal-400">
                    {activeSession.phoneNumber}
                  </p>
                )}
                <p className="text-[11px] text-slate-600 dark:text-slate-300 pt-1">
                  {activeSession.contactsCount || 0} contato(s) detectados nesta sessão
                </p>
              </div>

              <div className="space-y-2 pt-1">
                <button
                  type="button"
                  disabled={syncingContacts}
                  onClick={handleSyncContactsClick}
                  data-testid="wa-sync-contacts-btn"
                  className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-teal-600 dark:bg-teal-500 px-4 py-2.5 text-xs font-extrabold text-white dark:text-slate-950 hover:bg-teal-700 dark:hover:bg-teal-400 transition cursor-pointer disabled:opacity-60"
                >
                  {syncingContacts ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Users className="h-4 w-4" />
                  )}
                  <span>Sincronizar Contatos desta Conta</span>
                </button>

                <button
                  type="button"
                  onClick={onOpenConversations}
                  className="w-full inline-flex items-center justify-center gap-2 rounded-lg border border-teal-300 dark:border-teal-500/40 bg-teal-50 dark:bg-teal-500/12 px-4 py-2 text-xs font-bold text-teal-700 dark:text-teal-300 hover:bg-teal-100 dark:hover:bg-teal-500/20 transition cursor-pointer"
                >
                  <MessageSquare className="h-4 w-4" />
                  <span>Abrir Conversas</span>
                </button>

                <button
                  type="button"
                  disabled={disconnecting}
                  onClick={handleDisconnect}
                  data-testid="wa-disconnect-btn"
                  className="w-full inline-flex items-center justify-center gap-2 rounded-lg border border-rose-300 dark:border-rose-500/40 bg-rose-50 dark:bg-rose-950/40 px-4 py-2 text-xs font-bold text-rose-700 dark:text-rose-200 hover:bg-rose-100 dark:hover:bg-rose-950/70 transition cursor-pointer disabled:opacity-50"
                >
                  {disconnecting ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <LogOut className="h-4 w-4" />
                  )}
                  <span>Desconectar esta Conta</span>
                </button>
              </div>
            </div>
          ) : (
            <>
              <div
                className="flex h-[272px] w-[272px] items-center justify-center rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B1120] p-3"
                data-testid="wa-qr-container"
              >
                {isQrReady && activeSession.qrDataUrl ? (
                  <img
                    src={activeSession.qrDataUrl}
                    alt={`QR Code para conectar ${activeLine?.label || 'WhatsApp'} ao CRM APEX`}
                    data-testid="wa-qr-image"
                    className="h-full w-full rounded-lg bg-white p-2 object-contain"
                  />
                ) : isWaiting ? (
                  <div className="flex flex-col items-center gap-3 text-slate-600 dark:text-slate-300">
                    <Loader2 className="h-9 w-9 animate-spin text-teal-600 dark:text-teal-400" />
                    <span className="text-xs font-semibold">
                      Gerando sessão para {activeLine?.label}...
                    </span>
                  </div>
                ) : (
                  <div className="flex flex-col items-center gap-3 px-4 text-slate-500 dark:text-slate-400">
                    <QrCode className="h-14 w-14 text-slate-400 dark:text-slate-600" />
                    <span className="text-xs leading-relaxed">
                      Clique abaixo para gerar o QR Code exclusivo de{' '}
                      <strong className="text-slate-800 dark:text-slate-200">
                        {activeLine?.label}
                      </strong>
                      .
                    </span>
                  </div>
                )}
              </div>

              {isQrReady && activeSession.qrUpdatedAtIso && (
                <p className="text-[11px] font-mono-num text-slate-500 dark:text-slate-400">
                  QR atualizado às{' '}
                  {new Date(activeSession.qrUpdatedAtIso).toLocaleTimeString('pt-BR')}
                </p>
              )}

              <div className="w-full flex flex-col gap-2">
                {selectedMode === 'baileys' && (
                  <button
                    type="button"
                    disabled={isWaiting}
                    onClick={() => handleGenerateQr(isQrReady)}
                    data-testid="wa-generate-qr-btn"
                    className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-teal-600 dark:bg-teal-500 px-4 py-2.5 text-xs font-extrabold text-white dark:text-slate-950 hover:bg-teal-700 dark:hover:bg-teal-400 transition cursor-pointer disabled:opacity-60"
                  >
                    {isWaiting ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : isQrReady ? (
                      <RefreshCw className="h-4 w-4" />
                    ) : (
                      <QrCode className="h-4 w-4" />
                    )}
                    <span>
                      {isWaiting
                        ? 'Conectando...'
                        : isQrReady
                          ? 'Gerar Novo QR Code'
                          : 'Gerar QR Code desta Conta'}
                    </span>
                  </button>
                )}

                {(isQrReady || activeSession.status === 'error') && (
                  <button
                    type="button"
                    disabled={disconnecting}
                    onClick={handleDisconnect}
                    className="w-full rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B1120] px-3 py-2 text-xs font-bold text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-slate-100 transition cursor-pointer"
                  >
                    Cancelar / Limpar Sessão
                  </button>
                )}
              </div>
            </>
          )}
        </div>

        {/* Right: Instructions / Evolution Form / Test Sender */}
        <div className="lg:col-span-7 space-y-4">
          {activeError && (
            <div
              className="flex items-start gap-2.5 rounded-xl border border-rose-300 dark:border-rose-500/40 bg-rose-50 dark:bg-rose-950/35 p-3.5 text-xs text-rose-800 dark:text-rose-200"
              data-testid="wa-error-banner"
            >
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5 text-rose-600 dark:text-rose-300" />
              <span className="leading-relaxed">{activeError}</span>
            </div>
          )}

          {selectedMode === 'evolution' && !isConnected ? (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleGenerateQr(false);
              }}
              className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111A2E] p-5 space-y-3.5"
              data-testid="wa-evolution-form"
            >
              <div>
                <h3 className="text-sm font-extrabold text-slate-900 dark:text-slate-100">
                  Conectar "{activeLine?.label}" via Evolution API
                </h3>
                <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5">
                  Cada conta WhatsApp pode usar sua própria instância na Evolution API.
                </p>
              </div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                URL do Servidor Evolution
                <input
                  type="url"
                  required
                  value={evoBaseUrl}
                  onChange={(e) => setEvoBaseUrl(e.target.value)}
                  placeholder="https://evolution.suaempresa.com.br"
                  className="mt-1 w-full rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B1120] px-3 py-2 text-xs text-slate-900 dark:text-slate-100 focus:border-teal-500 dark:focus:border-teal-400 focus:outline-none"
                />
              </label>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Nome da Instância
                  <input
                    type="text"
                    required
                    value={evoInstance}
                    onChange={(e) => setEvoInstance(e.target.value)}
                    placeholder="ex: financeiro-apex"
                    className="mt-1 w-full rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B1120] px-3 py-2 text-xs text-slate-900 dark:text-slate-100 focus:border-teal-500 dark:focus:border-teal-400 focus:outline-none"
                  />
                </label>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  API Key
                  <input
                    type="password"
                    required
                    value={evoApiKey}
                    onChange={(e) => setEvoApiKey(e.target.value)}
                    placeholder="Chave da instância"
                    className="mt-1 w-full rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B1120] px-3 py-2 text-xs text-slate-900 dark:text-slate-100 focus:border-teal-500 dark:focus:border-teal-400 focus:outline-none"
                  />
                </label>
              </div>
              <button
                type="submit"
                disabled={isWaiting}
                className="inline-flex items-center justify-center gap-2 rounded-lg bg-teal-600 dark:bg-teal-500 px-4 py-2.5 text-xs font-extrabold text-white dark:text-slate-950 hover:bg-teal-700 dark:hover:bg-teal-400 transition cursor-pointer disabled:opacity-60"
              >
                {isWaiting ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <QrCode className="h-4 w-4" />
                )}
                <span>Buscar QR Code na Evolution API</span>
              </button>
            </form>
          ) : (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111A2E] p-5 space-y-4">
              <div className="flex items-center gap-2.5">
                <Smartphone className="h-5 w-5 text-teal-600 dark:text-teal-400" />
                <div>
                  <h3 className="text-sm font-extrabold text-slate-900 dark:text-slate-100">
                    Como conectar múltiplos WhatsApps no CRM
                  </h3>
                  <p className="text-xs text-slate-600 dark:text-slate-300">
                    Cada conta acima mantém sua sessão independente no servidor (WhatsApp normal ou Business)
                  </p>
                </div>
              </div>

              <ol className="space-y-3 text-xs text-slate-700 dark:text-slate-300">
                <li className="flex items-start gap-3">
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-teal-50 dark:bg-teal-500/20 font-mono-num text-[11px] font-extrabold text-teal-700 dark:text-teal-400">
                    1
                  </span>
                  <span className="pt-0.5 leading-relaxed">
                    Selecione uma conta acima (ou clique em{' '}
                    <strong className="text-slate-900 dark:text-slate-100">
                      Adicionar outro WhatsApp
                    </strong>
                    ) e clique em{' '}
                    <strong className="text-slate-900 dark:text-slate-100">
                      Gerar QR Code desta Conta
                    </strong>
                    .
                  </span>
                </li>
                <li className="flex items-start gap-3">
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-teal-50 dark:bg-teal-500/20 font-mono-num text-[11px] font-extrabold text-teal-700 dark:text-teal-400">
                    2
                  </span>
                  <span className="pt-0.5 leading-relaxed">
                    No celular correspondente, abra o WhatsApp →{' '}
                    <strong className="text-slate-900 dark:text-slate-100">
                      Aparelhos conectados
                    </strong>{' '}
                    →{' '}
                    <strong className="text-slate-900 dark:text-slate-100">
                      Conectar aparelho
                    </strong>{' '}
                    e leia o QR Code.
                  </span>
                </li>
                <li className="flex items-start gap-3">
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-teal-50 dark:bg-teal-500/20 font-mono-num text-[11px] font-extrabold text-teal-700 dark:text-teal-400">
                    3
                  </span>
                  <span className="pt-0.5 leading-relaxed">
                    Repita para outros aparelhos se desejar operar com 2 ou mais números ao mesmo
                    tempo. Nos fluxos, você decide livremente se quer atender em um só número ou
                    direcionar por setor.
                  </span>
                </li>
              </ol>
            </div>
          )}

          {/* Real Test Message Box (shown when selected account is connected) */}
          {isConnected && (
            <form
              onSubmit={handleSendTest}
              className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111A2E] p-5 space-y-3"
              data-testid="wa-test-send-form"
            >
              <div>
                <h3 className="text-sm font-extrabold text-slate-900 dark:text-slate-100">
                  Testar Envio Real por "{activeLine?.label}"
                </h3>
                <p className="text-[11px] text-slate-600 dark:text-slate-300 mt-0.5">
                  Valida automaticamente o número (com ou sem 9º dígito brasileiro) antes de enviar.
                </p>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Número com DDD
                  <input
                    type="text"
                    required
                    value={testPhone}
                    onChange={(e) => setTestPhone(e.target.value)}
                    placeholder="(11) 99999-8888"
                    className="mt-1 w-full rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B1120] px-3 py-2 font-mono-num text-xs text-slate-900 dark:text-slate-100 focus:border-teal-500 dark:focus:border-teal-400 focus:outline-none"
                  />
                </label>
                <label className="sm:col-span-2 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Mensagem
                  <input
                    type="text"
                    required
                    value={testMessage}
                    onChange={(e) => setTestMessage(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B1120] px-3 py-2 text-xs text-slate-900 dark:text-slate-100 focus:border-teal-500 dark:focus:border-teal-400 focus:outline-none"
                  />
                </label>
              </div>
              {testResult && (
                <div
                  className={`rounded-lg border px-3 py-2 text-xs ${
                    testResult.ok
                      ? 'border-teal-300 dark:border-teal-500/40 bg-teal-50 dark:bg-teal-500/14 text-teal-700 dark:text-teal-300'
                      : 'border-rose-300 dark:border-rose-500/40 bg-rose-50 dark:bg-rose-950/35 text-rose-700 dark:text-rose-200'
                  }`}
                >
                  {testResult.text}
                </div>
              )}
              <button
                type="submit"
                disabled={sendingTest}
                className="inline-flex items-center gap-1.5 rounded-lg bg-teal-600 dark:bg-teal-500 px-4 py-2 text-xs font-extrabold text-white dark:text-slate-950 hover:bg-teal-700 dark:hover:bg-teal-400 transition cursor-pointer disabled:opacity-50"
              >
                {sendingTest ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Send className="h-3.5 w-3.5" />
                )}
                <span>Enviar por esta Conta</span>
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
};
