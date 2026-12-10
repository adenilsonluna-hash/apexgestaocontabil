import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  Ban,
  Bot,
  CalendarPlus,
  CheckCheck,
  CheckCircle2,
  LayoutGrid,
  Loader2,
  MessageSquarePlus,
  Phone,
  QrCode,
  RefreshCw,
  RotateCcw,
  Search,
  Send,
  ShieldCheck,
  Smartphone,
  Sparkles,
  UserCheck,
  X,
} from 'lucide-react';
import {
  CrmApexState,
  CrmContact,
  CrmMessage,
  CrmMessageButton,
  CrmWhatsappLine,
} from '../../types/crmApex';
import {
  resolveWhatsappSessionAccountId,
  type WhatsappBridgeClientSnapshot,
} from './CrmWhatsappConnectView';
import { normalizeWhatsappLines } from '../../utils/crmWhatsappMulti';
import {
  appendMessageToConversation,
  compileAgentKnowledgeContext,
  compileAgentSystemPrompt,
  ensureContactConversation,
  getActiveChatAutomationAgent,
  getInitials,
  getTonePresetMeta,
  moveDealToStage,
  normalizeWhatsappPhone,
} from '../../utils/crmApexEngine';
import { canonicalPhoneMatchKey } from '../../utils/crmContactsSync';
import { normalizeAiGenerationParams } from '../../utils/crmAiParams';
import {
  buildAttendanceContextKey,
  buildStrictlyIsolatedFlowAiContext,
  getIsolatedAttendanceHistory,
} from '../../utils/crmDispatchLots';
import {
  DEFAULT_FIRST_CONTACT_BUTTON_PRESETS,
  buildFirstContactMessageForRecipient,
  formatMessageWithButtonsForWhatsapp,
  hasContactReceivedOutboundMessage,
  normalizeMessageButtons,
  resolveInteractiveButtonClick,
} from '../../utils/crmMessageButtons';
import {
  CrmMessageButtonsComposer,
  getInteractiveButtonClasses,
  renderButtonActionIcon,
} from './CrmMessageButtonsComposer';
import { brl, uid } from '../../utils/format';

interface CrmInboxViewProps {
  crmState: CrmApexState;
  actorName: string;
  whatsappConnected: boolean;
  whatsappSessions?: WhatsappBridgeClientSnapshot[];
  whatsappLines?: CrmWhatsappLine[];
  initialConversationId?: string | null;
  onUpdateCrmState: (updater: (prev: CrmApexState) => CrmApexState) => void;
  onOpenWhatsappConnect: () => void;
  onScheduleFromConversation?: (draft: {
    contactId: string;
    contactName: string;
    contactPhone?: string;
    conversationId: string;
    sector?: string;
    sourceExcerpt?: string;
  }) => void;
  onRefreshWhatsappStatus: () => Promise<boolean>;
  onNotify: (msg: string, isOk?: boolean) => void;
}

function formatTimeHm(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
}

export const CrmInboxView: React.FC<CrmInboxViewProps> = ({
  crmState,
  actorName,
  whatsappConnected,
  whatsappSessions = [],
  whatsappLines = [],
  initialConversationId,
  onUpdateCrmState,
  onOpenWhatsappConnect,
  onScheduleFromConversation,
  onRefreshWhatsappStatus,
  onNotify,
}) => {
  const [filterStatus, setFilterStatus] = useState<
    'todas' | 'aberta' | 'primeiro_contato' | 'finalizada'
  >('todas');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedConvId, setSelectedConvId] = useState<string>(
    initialConversationId || crmState.conversations[0]?.id || '',
  );
  const [draftMessage, setDraftMessage] = useState('');
  const [attachedButtons, setAttachedButtons] = useState<CrmMessageButton[]>([]);
  const [buttonsDrawerOpen, setButtonsDrawerOpen] = useState(false);
  const [sending, setSending] = useState(false);
  const [retryingMsgId, setRetryingMsgId] = useState<string | null>(null);
  const [aiLoading, setAiLoading] = useState(false);
  const [manualAccountId, setManualAccountId] = useState<string>('');

  // New chat panel (existing contact OR direct WhatsApp phone number)
  const [newChatOpen, setNewChatOpen] = useState(false);
  const [newChatMode, setNewChatMode] = useState<'contact' | 'phone'>('contact');
  const [newChatContactId, setNewChatContactId] = useState(crmState.contacts[0]?.id || '');
  const [newChatPhone, setNewChatPhone] = useState('');
  const [newChatName, setNewChatName] = useState('');

  const contactsById = useMemo(
    () => new Map(crmState.contacts.map((c) => [c.id, c])),
    [crmState.contacts],
  );

  const activeAiAgent = useMemo(
    () => getActiveChatAutomationAgent(crmState.aiAgents),
    [crmState.aiAgents],
  );

  const firstContactConvCount = useMemo(
    () =>
      crmState.conversations.filter(
        (conv) => !hasContactReceivedOutboundMessage(conv.contactId, crmState.conversations),
      ).length,
    [crmState.conversations],
  );

  const filteredConversations = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return crmState.conversations
      .filter((conv) => {
        if (filterStatus === 'primeiro_contato') {
          if (hasContactReceivedOutboundMessage(conv.contactId, crmState.conversations)) {
            return false;
          }
        } else if (filterStatus !== 'todas' && conv.status !== filterStatus) {
          return false;
        }
        if (!q) return true;
        const contact = contactsById.get(conv.contactId);
        const lastBody = conv.messages[conv.messages.length - 1]?.body || '';
        return `${contact?.name || ''} ${contact?.company || ''} ${contact?.phone || ''} ${lastBody}`
          .toLowerCase()
          .includes(q);
      })
      .sort((a, b) => Date.parse(b.lastMessageAtIso) - Date.parse(a.lastMessageAtIso));
  }, [crmState.conversations, contactsById, filterStatus, searchQuery]);

  const activeConv = useMemo(() => {
    return (
      crmState.conversations.find((c) => c.id === selectedConvId) ||
      filteredConversations[0] ||
      crmState.conversations[0] ||
      null
    );
  }, [crmState.conversations, filteredConversations, selectedConvId]);

  const activeContact = activeConv ? contactsById.get(activeConv.contactId) || null : null;
  const activeIsFirstContact = useMemo(
    () =>
      activeContact
        ? !hasContactReceivedOutboundMessage(activeContact.id, crmState.conversations)
        : false,
    [activeContact, crmState.conversations],
  );

  const activeDeal = useMemo(() => {
    if (!activeContact) return null;
    return (
      crmState.deals.find(
        (d) => d.conversationId === activeConv?.id || d.contactId === activeContact.id,
      ) || null
    );
  }, [crmState.deals, activeContact, activeConv]);

  const availableWhatsappAccounts = useMemo(() => {
    const normalized =
      whatsappLines.length > 0
        ? whatsappLines
        : normalizeWhatsappLines(crmState.whatsappLines, crmState.connection.phoneNumber);
    const sessionByAccId = new Map<string, WhatsappBridgeClientSnapshot>();
    whatsappSessions.forEach((s) => {
      sessionByAccId.set(s.accountId || 'default', s);
    });
    return normalized.map((line) => {
      const accountId = resolveWhatsappSessionAccountId(line);
      const snap = sessionByAccId.get(accountId);
      return {
        accountId,
        label: line.label,
        department: line.department,
        phoneNumber: snap?.phoneNumber || line.phoneNumber,
        connected: snap?.status === 'connected' || line.connectionStatus === 'connected',
      };
    });
  }, [whatsappLines, crmState.whatsappLines, crmState.connection.phoneNumber, whatsappSessions]);

  const effectiveAccountId = useMemo(() => {
    if (
      manualAccountId &&
      availableWhatsappAccounts.some((acc) => acc.accountId === manualAccountId)
    ) {
      return manualAccountId;
    }
    if (
      activeConv?.whatsappAccountId &&
      availableWhatsappAccounts.some((acc) => acc.accountId === activeConv.whatsappAccountId)
    ) {
      return activeConv.whatsappAccountId;
    }
    const firstConnected = availableWhatsappAccounts.find((acc) => acc.connected);
    return firstConnected?.accountId || availableWhatsappAccounts[0]?.accountId || 'default';
  }, [manualAccountId, activeConv?.whatsappAccountId, availableWhatsappAccounts]);

  const activeAccountMeta = useMemo(
    () => availableWhatsappAccounts.find((a) => a.accountId === effectiveAccountId) || null,
    [availableWhatsappAccounts, effectiveAccountId],
  );

  const handleSelectConversation = (convId: string) => {
    setSelectedConvId(convId);
    onUpdateCrmState((prev) => ({
      ...prev,
      conversations: prev.conversations.map((c) =>
        c.id === convId ? { ...c, unreadCount: 0 } : c,
      ),
    }));
  };

  const handleApplyFirstContactTemplate = () => {
    if (!activeContact) return;
    const preset = DEFAULT_FIRST_CONTACT_BUTTON_PRESETS[0];
    const message = buildFirstContactMessageForRecipient(
      preset.suggestedMessage,
      activeContact.name,
    );
    setDraftMessage(message);
    setAttachedButtons(
      preset.buttons.map((b) => ({
        ...b,
        id: `btn-${b.action}-${uid()}`,
      })),
    );
    setButtonsDrawerOpen(true);
    onNotify(
      `Modelo de 1º contato com botões (Entrar no Grupo, Continuar, Sair) aplicado para ${activeContact.name}.`,
    );
  };

  const handleStartNewChat = (e: React.FormEvent) => {
    e.preventDefault();
    if (newChatMode === 'contact') {
      const targetId = newChatContactId || crmState.contacts[0]?.id;
      if (!targetId) return;
      let targetConvId = '';
      onUpdateCrmState((prev) => {
        const res = ensureContactConversation(prev, targetId);
        targetConvId = res.conversationId;
        return res.nextState;
      });
      if (targetConvId) setSelectedConvId(targetConvId);
      setNewChatOpen(false);
      return;
    }

    const normalized = normalizeWhatsappPhone(newChatPhone);
    if (!normalized.digits || normalized.digits.length < 10) {
      onNotify('Informe um número de WhatsApp válido com DDD (ex: 11999998888).', false);
      return;
    }

    const key = canonicalPhoneMatchKey(normalized.digits);
    let targetConvId = '';

    onUpdateCrmState((prev) => {
      let existing = prev.contacts.find((c) => canonicalPhoneMatchKey(c.phone) === key);
      let next = prev;
      if (!existing) {
        const displayName = newChatName.trim() || normalized.formatted;
        const created: CrmContact = {
          id: `ct-${uid()}`,
          name: displayName,
          company: '',
          phone: normalized.formatted,
          email: '',
          avatarInitials: getInitials(displayName),
          avatarTone: '#0D9488',
          notes: '',
          createdAtIso: new Date().toISOString(),
          source: 'manual',
        };
        existing = created;
        next = {
          ...next,
          contacts: [created, ...next.contacts],
        };
      }
      const ensured = ensureContactConversation(next, existing.id);
      targetConvId = ensured.conversationId;
      return ensured.nextState;
    });

    if (targetConvId) setSelectedConvId(targetConvId);
    setNewChatPhone('');
    setNewChatName('');
    setNewChatOpen(false);
  };

  const dispatchViaWhatsapp = async (
    contact: CrmContact,
    body: string,
    buttons?: CrmMessageButton[],
  ): Promise<{ delivered: boolean; resolvedJid?: string; error?: string }> => {
    if (!contact.phone?.trim()) {
      return { delivered: false, error: 'Este contato não possui número de WhatsApp cadastrado.' };
    }

    let isLiveConnected = whatsappConnected;
    if (!isLiveConnected) {
      isLiveConnected = await onRefreshWhatsappStatus();
    }

    if (!isLiveConnected) {
      return { delivered: false };
    }

    const normalizedBtns = normalizeMessageButtons(buttons);
    const formattedText = formatMessageWithButtonsForWhatsapp(body, normalizedBtns);

    try {
      const res = await fetch('/api/crm-apex/whatsapp/send', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'apex-ui',
        },
        body: JSON.stringify({
          phone: contact.phone,
          text: formattedText,
          jid: contact.whatsappJid,
          accountId: effectiveAccountId,
          buttons: normalizedBtns.length > 0 ? normalizedBtns : undefined,
        }),
      });
      const data = await res.json();
      if (res.ok && data?.ok && data?.delivered) {
        return {
          delivered: true,
          resolvedJid: typeof data.resolvedJid === 'string' ? data.resolvedJid : undefined,
        };
      }
      return {
        delivered: false,
        error: data?.error || 'Não foi possível entregar a mensagem pelo WhatsApp.',
      };
    } catch {
      return {
        delivered: false,
        error: 'Erro de comunicação com o servidor do WhatsApp.',
      };
    }
  };

  const handleSendMessage = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!activeConv || !activeContact) return;
    const body = draftMessage.trim();
    if (!body || sending) return;

    const cleanButtons = normalizeMessageButtons(attachedButtons);
    const wasFirstContact = activeIsFirstContact;

    setSending(true);
    const result = await dispatchViaWhatsapp(activeContact, body, cleanButtons);

    const msg: CrmMessage = {
      id: `msg-${uid()}`,
      conversationId: activeConv.id,
      sender: 'humano',
      senderName: actorName,
      body,
      createdAtIso: new Date().toISOString(),
      whatsappDelivered: result.delivered,
      whatsappError: result.error,
      whatsappAccountId: effectiveAccountId,
      whatsappAccountLabel: activeAccountMeta?.label,
      buttons: cleanButtons.length > 0 ? cleanButtons : undefined,
      isFirstContactTemplate: wasFirstContact && cleanButtons.length > 0,
    };

    onUpdateCrmState((prev) => {
      let next = appendMessageToConversation(prev, activeConv.id, msg);
      next = {
        ...next,
        conversations: next.conversations.map((conv) =>
          conv.id === activeConv.id
            ? { ...conv, whatsappAccountId: effectiveAccountId }
            : conv,
        ),
      };
      if (result.resolvedJid && activeContact.whatsappJid !== result.resolvedJid) {
        next = {
          ...next,
          contacts: next.contacts.map((c) =>
            c.id === activeContact.id ? { ...c, whatsappJid: result.resolvedJid } : c,
          ),
        };
      }
      return next;
    });

    if (result.delivered) {
      onNotify(
        cleanButtons.length > 0
          ? `Mensagem com ${cleanButtons.length} botão(ões) enviada para ${activeContact.name}.`
          : `Mensagem enviada no WhatsApp para ${activeContact.name}.`,
      );
    } else if (result.error) {
      onNotify(`Erro no WhatsApp: ${result.error}`, false);
    } else if (cleanButtons.length > 0) {
      onNotify(
        `Mensagem com ${cleanButtons.length} botão(ões) salva na conversa de ${activeContact.name}.`,
      );
    }

    setDraftMessage('');
    setAttachedButtons([]);
    setButtonsDrawerOpen(false);
    setSending(false);
  };

  const handleMessageButtonClick = (msg: CrmMessage, btn: CrmMessageButton) => {
    if (!activeConv || !activeContact) return;
    const outcome = resolveInteractiveButtonClick(btn, activeContact.name);
    const nowIso = new Date().toISOString();

    if (outcome.openUrl && typeof navigator !== 'undefined' && navigator.clipboard) {
      void navigator.clipboard.writeText(outcome.openUrl).catch(() => {});
    }

    onUpdateCrmState((prev) => {
      let next: CrmApexState = {
        ...prev,
        conversations: prev.conversations.map((conv) =>
          conv.id !== activeConv.id
            ? conv
            : {
                ...conv,
                messages: conv.messages.map((m) =>
                  m.id === msg.id ? { ...m, clickedButtonId: btn.id } : m,
                ),
              },
        ),
      };

      if (outcome.markOptOut) {
        next = {
          ...next,
          contacts: next.contacts.map((c) =>
            c.id === activeContact.id
              ? { ...c, optedOut: true, optedOutAtIso: nowIso }
              : c,
          ),
        };
      }

      if (outcome.clientReplyText) {
        const replyMsg: CrmMessage = {
          id: `msg-btn-${uid()}`,
          conversationId: activeConv.id,
          sender: 'cliente',
          senderName: activeContact.name,
          body: outcome.clientReplyText,
          createdAtIso: nowIso,
        };
        next = appendMessageToConversation(next, activeConv.id, replyMsg);
      }

      return next;
    });

    onNotify(outcome.toastMessage, !outcome.markOptOut);
  };

  const handleReactivateContact = () => {
    if (!activeContact) return;
    onUpdateCrmState((prev) => ({
      ...prev,
      contacts: prev.contacts.map((c) =>
        c.id === activeContact.id
          ? { ...c, optedOut: false, optedOutAtIso: undefined }
          : c,
      ),
    }));
    onNotify(`${activeContact.name} reativado(a) para receber mensagens novamente.`);
  };

  const handleRetryMessage = async (msg: CrmMessage) => {
    if (!activeConv || !activeContact || retryingMsgId) return;
    setRetryingMsgId(msg.id);
    const result = await dispatchViaWhatsapp(activeContact, msg.body, msg.buttons);

    onUpdateCrmState((prev) => ({
      ...prev,
      contacts:
        result.resolvedJid && activeContact.whatsappJid !== result.resolvedJid
          ? prev.contacts.map((c) =>
              c.id === activeContact.id ? { ...c, whatsappJid: result.resolvedJid } : c,
            )
          : prev.contacts,
      conversations: prev.conversations.map((conv) =>
        conv.id !== activeConv.id
          ? conv
          : {
              ...conv,
              messages: conv.messages.map((m) =>
                m.id === msg.id
                  ? {
                      ...m,
                      whatsappDelivered: result.delivered,
                      whatsappError: result.delivered
                        ? undefined
                        : result.error || 'WhatsApp desconectado.',
                    }
                  : m,
              ),
            },
      ),
    }));

    if (result.delivered) {
      onNotify('Mensagem reenviada com sucesso pelo WhatsApp!');
    } else {
      onNotify(result.error || 'Conecte o WhatsApp via QR Code para reenviar.', false);
    }
    setRetryingMsgId(null);
  };

  const handleAiReply = async () => {
    if (!activeConv || !activeContact || !activeAiAgent) return;
    setAiLoading(true);
    try {
      const toneMeta = getTonePresetMeta(activeAiAgent.toneOfVoice);
      const aiParams = normalizeAiGenerationParams(activeAiAgent);
      const activeCtx = activeConv.activeAttendanceContext;
      const boundFlow = activeCtx
        ? (crmState.flows || []).find((f) => f.id === activeCtx.fluxo_id)
        : undefined;

      let requestBody: Record<string, unknown>;
      if (activeCtx && boundFlow) {
        const isolatedHistory = activeCtx.contextKey
          ? getIsolatedAttendanceHistory(
              crmState.isolatedAttendanceMemory,
              activeCtx.contextKey,
            )
          : [];
        const fallbackHistory = activeConv.messages
          .filter(
            (m): m is CrmMessage & { sender: 'cliente' | 'humano' | 'ia' } =>
              m.sender !== 'nota' &&
              (!m.attendanceContext ||
                m.attendanceContext.contextKey === activeCtx.contextKey),
          )
          .slice(-12)
          .map((m) => ({
            id: m.id,
            sender: m.sender,
            senderName: m.senderName,
            body: m.body,
            createdAtIso: m.createdAtIso,
          }));
        const empId = activeCtx.empresa_id || boundFlow.empresa_id || 'emp-escritorio-padrao';
        const nicheId = activeCtx.nicho_id || boundFlow.nicheId;
        const flowId = activeCtx.fluxo_id || boundFlow.id;
        const campId = activeCtx.campanha_id || `inbox_${boundFlow.id}`;
        const lotId = activeCtx.lote_id || `inbox_lote_${activeConv.id}`;
        const contactId = activeCtx.contato_id || activeContact.id;
        const fullAttendanceCtx = {
          empresa_id: empId,
          nicho_id: nicheId,
          fluxo_id: flowId,
          campanha_id: campId,
          lote_id: lotId,
          contato_id: contactId,
          contextKey:
            activeCtx.contextKey ||
            buildAttendanceContextKey({
              empresa_id: empId,
              nicho_id: nicheId,
              fluxo_id: flowId,
              campanha_id: campId,
              lote_id: lotId,
              contato_id: contactId,
            }),
          empresaNome:
            activeCtx.empresaNome || boundFlow.empresaNome || activeContact.company || 'Empresa',
          nichoLabel: activeCtx.nichoLabel,
          fluxoNome: activeCtx.fluxoNome || boundFlow.name,
          campanhaTitulo: activeCtx.campanhaTitulo,
          loteCodigo: activeCtx.loteCodigo,
        };
        const isolatedAi = buildStrictlyIsolatedFlowAiContext({
          flow: boundFlow,
          companyName: fullAttendanceCtx.empresaNome,
          nicheLabel: fullAttendanceCtx.nichoLabel,
          attendanceContext: fullAttendanceCtx,
          stepTitle: 'Atendimento Manual (Inbox)',
          stepGuidance:
            'Responda de forma objetiva respeitando estritamente a empresa, o nicho e o lote vinculados a este atendimento.',
          isolatedHistory:
            isolatedHistory.length > 0 ? isolatedHistory : fallbackHistory,
        });
        requestBody = {
          action: 'auto_reply',
          contactName: activeContact.name,
          companyName: isolatedAi.companyName,
          messages: isolatedAi.messages,
          agentPrompt: isolatedAi.agentPrompt,
          toneOfVoice: isolatedAi.toneOfVoice,
          toneInstructions: isolatedAi.toneInstructions,
          knowledgeBase: isolatedAi.knowledgeBase,
          model: activeAiAgent.model,
          temperature: aiParams.temperature,
          maxOutputTokens: aiParams.maxOutputTokens,
        };
      } else {
        requestBody = {
          action: 'auto_reply',
          contactName: activeContact.name,
          companyName: activeContact.company,
          messages: activeConv.messages.slice(-12),
          agentPrompt: compileAgentSystemPrompt(activeAiAgent),
          toneOfVoice: `${toneMeta.label} — ${toneMeta.directive}`,
          toneInstructions: activeAiAgent.toneInstructions || '',
          knowledgeBase: compileAgentKnowledgeContext(activeAiAgent),
          model: activeAiAgent.model,
          temperature: aiParams.temperature,
          maxOutputTokens: aiParams.maxOutputTokens,
        };
      }

      const res = await fetch('/api/crm-apex/copilot', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'apex-ui',
        },
        body: JSON.stringify(requestBody),
      });
      const data = await res.json();
      if (!res.ok || !data?.ok || !data?.output) {
        onNotify(data?.error || 'Não foi possível gerar resposta com a IA.', false);
        return;
      }
      setDraftMessage(data.output.trim());
      onNotify(
        activeCtx && boundFlow
          ? `Resposta sugerida com isolamento (${activeCtx.empresaNome} · ${activeCtx.nichoLabel}).`
          : `Resposta sugerida por ${activeAiAgent.name}. Revise e clique em Enviar.`,
      );
    } catch {
      onNotify('Erro ao acionar o Agente de IA.', false);
    } finally {
      setAiLoading(false);
    }
  };

  const handleToggleStatus = () => {
    if (!activeConv) return;
    const nextStatus = activeConv.status === 'aberta' ? 'finalizada' : 'aberta';
    onUpdateCrmState((prev) => ({
      ...prev,
      conversations: prev.conversations.map((c) =>
        c.id === activeConv.id ? { ...c, status: nextStatus } : c,
      ),
    }));
    onNotify(nextStatus === 'finalizada' ? 'Conversa finalizada.' : 'Conversa reaberta.');
  };

  const handleUpdateNotes = (notes: string) => {
    if (!activeContact) return;
    onUpdateCrmState((prev) => ({
      ...prev,
      contacts: prev.contacts.map((c) => (c.id === activeContact.id ? { ...c, notes } : c)),
    }));
  };

  const handleMoveDealStage = (stageId: string) => {
    if (!activeDeal) return;
    const nowIso = new Date().toISOString();
    onUpdateCrmState((prev) => ({
      ...prev,
      deals: moveDealToStage(prev.deals, activeDeal.id, stageId, nowIso),
    }));
    onNotify('Etapa do negócio atualizada no Funil.');
  };

  return (
    <div
      className="grid grid-cols-1 lg:grid-cols-12 gap-4 min-h-[620px] lg:h-[680px]"
      data-testid="crm-inbox-view"
    >
      {/* Column 1: Conversations List */}
      <div className="lg:col-span-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111A2E] flex flex-col overflow-hidden">
        <div className="p-3 border-b border-slate-200 dark:border-slate-800 space-y-2.5">
          <div className="flex items-center gap-2">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Buscar conversa..."
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] pl-8 pr-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:border-teal-500 focus:outline-none"
              />
            </div>
            <button
              type="button"
              onClick={() => setNewChatOpen((v) => !v)}
              title="Iniciar nova conversa"
              aria-label="Iniciar nova conversa"
              data-testid="crm-new-chat-btn"
              className="rounded-lg bg-teal-600 dark:bg-teal-500 p-1.5 text-white dark:text-slate-950 hover:bg-teal-700 dark:hover:bg-teal-400 transition cursor-pointer shrink-0"
            >
              <MessageSquarePlus className="h-4 w-4" />
            </button>
          </div>

          {newChatOpen && (
            <form
              onSubmit={handleStartNewChat}
              className="rounded-lg border border-teal-300 dark:border-teal-500/40 bg-teal-50/50 dark:bg-[#0B1120] p-2.5 space-y-2"
              data-testid="crm-new-chat-form"
            >
              <div className="flex items-center justify-between text-[11px] font-bold text-teal-800 dark:text-teal-300">
                <span>Nova Conversa</span>
                <button
                  type="button"
                  onClick={() => setNewChatOpen(false)}
                  aria-label="Fechar nova conversa"
                  className="text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>

              <div className="grid grid-cols-2 gap-1 rounded-md bg-white dark:bg-[#111A2E] p-0.5 border border-slate-200 dark:border-slate-700">
                <button
                  type="button"
                  onClick={() => setNewChatMode('contact')}
                  className={`rounded py-1 text-[10px] font-bold transition cursor-pointer ${
                    newChatMode === 'contact'
                      ? 'bg-teal-50 dark:bg-teal-500/20 text-teal-800 dark:text-teal-300'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  Contato salvo
                </button>
                <button
                  type="button"
                  onClick={() => setNewChatMode('phone')}
                  data-testid="crm-new-chat-phone-tab"
                  className={`rounded py-1 text-[10px] font-bold transition cursor-pointer ${
                    newChatMode === 'phone'
                      ? 'bg-teal-50 dark:bg-teal-500/20 text-teal-800 dark:text-teal-300'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  Digitar número
                </button>
              </div>

              {newChatMode === 'contact' ? (
                <select
                  value={newChatContactId}
                  onChange={(e) => setNewChatContactId(e.target.value)}
                  className="w-full rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111A2E] px-2 py-1.5 text-xs text-slate-900 dark:text-slate-100"
                >
                  {crmState.contacts.map((ct) => (
                    <option key={ct.id} value={ct.id}>
                      {ct.name} {ct.phone ? `(${ct.phone})` : ''}
                    </option>
                  ))}
                </select>
              ) : (
                <div className="space-y-1.5">
                  <input
                    type="text"
                    required
                    value={newChatPhone}
                    onChange={(e) => setNewChatPhone(e.target.value)}
                    placeholder="WhatsApp com DDD (ex: 11999998888)"
                    data-testid="crm-new-chat-phone-input"
                    className="w-full rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111A2E] px-2.5 py-1.5 font-mono-num text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:border-teal-500 focus:outline-none"
                  />
                  <input
                    type="text"
                    value={newChatName}
                    onChange={(e) => setNewChatName(e.target.value)}
                    placeholder="Nome do contato (opcional)"
                    data-testid="crm-new-chat-name-input"
                    className="w-full rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111A2E] px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:border-teal-500 focus:outline-none"
                  />
                </div>
              )}

              <button
                type="submit"
                data-testid="crm-new-chat-submit"
                className="w-full rounded-md bg-teal-600 dark:bg-teal-500 py-1.5 text-xs font-extrabold text-white dark:text-slate-950 hover:bg-teal-700 dark:hover:bg-teal-400 cursor-pointer"
              >
                Abrir Chat
              </button>
            </form>
          )}

          <div className="grid grid-cols-4 gap-1 rounded-lg bg-slate-100 dark:bg-[#0B1120] p-0.5 border border-slate-200 dark:border-slate-800">
            {(
              [
                ['todas', 'Todas'],
                ['aberta', 'Abertas'],
                ['primeiro_contato', `1º (${firstContactConvCount})`],
                ['finalizada', 'Finaliz.'],
              ] as const
            ).map(([k, label]) => (
              <button
                key={k}
                type="button"
                data-testid={`crm-inbox-filter-${k}`}
                onClick={() => setFilterStatus(k)}
                className={`rounded-md py-1 text-[10.5px] font-bold transition cursor-pointer truncate px-1 ${
                  filterStatus === k
                    ? 'bg-white dark:bg-teal-500/20 text-teal-800 dark:text-teal-300 shadow-2xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex-1 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800/80">
          {filteredConversations.length === 0 ? (
            <div className="p-6 text-center text-xs text-slate-500 dark:text-slate-400">
              Nenhuma conversa encontrada.
            </div>
          ) : (
            filteredConversations.map((conv) => {
              const contact = contactsById.get(conv.contactId);
              const lastMsg = conv.messages[conv.messages.length - 1];
              const isSelected = activeConv?.id === conv.id;
              const isFirstContact = !hasContactReceivedOutboundMessage(
                conv.contactId,
                crmState.conversations,
              );
              return (
                <button
                  key={conv.id}
                  type="button"
                  onClick={() => handleSelectConversation(conv.id)}
                  data-testid={`crm-conv-item-${conv.id}`}
                  className={`w-full text-left p-3 transition flex items-start gap-2.5 cursor-pointer ${
                    isSelected
                      ? 'bg-teal-50/90 dark:bg-teal-500/15'
                      : 'hover:bg-slate-50 dark:hover:bg-slate-800/60'
                  }`}
                >
                  <div
                    className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-xs font-extrabold text-white"
                    style={{ backgroundColor: contact?.avatarTone || '#0D9488' }}
                  >
                    {contact?.avatarInitials || 'LD'}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate text-xs font-extrabold text-slate-900 dark:text-slate-100">
                        {contact?.name || 'Contato'}
                      </span>
                      <span className="shrink-0 font-mono-num text-[10px] text-slate-500 dark:text-slate-400">
                        {formatTimeHm(conv.lastMessageAtIso)}
                      </span>
                    </div>
                    <p className="mt-0.5 truncate text-[11px] text-slate-600 dark:text-slate-400">
                      {lastMsg
                        ? lastMsg.body
                        : 'Primeiro contato · nenhuma mensagem enviada'}
                    </p>
                    <div className="mt-1 flex flex-wrap items-center gap-2 text-[10px] font-bold">
                      {conv.assignedSector && (
                        <span className="text-indigo-700 dark:text-indigo-300">
                          Setor: {conv.assignedSector}
                        </span>
                      )}
                      {isFirstContact && (
                        <span className="text-teal-700 dark:text-teal-300">
                          1º contato
                        </span>
                      )}
                      {contact?.optedOut && (
                        <span className="text-rose-600 dark:text-rose-400">
                          Opt-out (Saiu)
                        </span>
                      )}
                    </div>
                  </div>
                  {conv.unreadCount > 0 && (
                    <span className="mt-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-teal-600 dark:bg-teal-500 px-1 font-mono-num text-[10px] font-extrabold text-white dark:text-slate-950">
                      {conv.unreadCount}
                    </span>
                  )}
                </button>
              );
            })
          )}
        </div>
      </div>

      {/* Column 2: Chat Thread */}
      <div className="lg:col-span-6 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111A2E] flex flex-col overflow-hidden">
        {!activeConv || !activeContact ? (
          <div className="flex-1 flex flex-col items-center justify-center p-8 text-center text-xs text-slate-500 dark:text-slate-400">
            Selecione uma conversa à esquerda ou clique no botão + para iniciar um atendimento.
          </div>
        ) : (
          <>
            {/* Chat Header */}
            <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-[#0E1729] flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <div
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-xs font-extrabold text-white"
                  style={{ backgroundColor: activeContact.avatarTone || '#0D9488' }}
                >
                  {activeContact.avatarInitials}
                </div>
                <div className="min-w-0">
                  <div className="truncate text-sm font-extrabold text-slate-900 dark:text-slate-100">
                    {activeContact.name}
                  </div>
                  <div className="truncate text-[11px] text-slate-600 dark:text-slate-400 flex items-center gap-1.5">
                    <Phone className="h-3 w-3 shrink-0 text-teal-600 dark:text-teal-400" />
                    <span className="font-mono-num">{activeContact.phone || 'Sem telefone'}</span>
                    {activeContact.company ? ` · ${activeContact.company}` : ''}
                    {activeConv.assignedSector ? (
                      <span
                        data-testid="inbox-assigned-sector"
                        className="font-bold text-indigo-700 dark:text-indigo-300"
                      >
                        · Setor: {activeConv.assignedSector}
                      </span>
                    ) : null}
                  </div>
                  {activeConv.activeAttendanceContext && (
                    <div
                      data-testid="inbox-isolated-context-bar"
                      className="mt-0.5 truncate text-[10px] font-semibold text-teal-700 dark:text-teal-300 flex items-center gap-1"
                    >
                      <ShieldCheck className="h-3 w-3 shrink-0" />
                      <span>
                        {activeConv.activeAttendanceContext.empresaNome} ·{' '}
                        {activeConv.activeAttendanceContext.nichoLabel} ·{' '}
                        {activeConv.activeAttendanceContext.fluxoNome}
                        {activeConv.activeAttendanceContext.loteCodigo
                          ? ` · Lote ${activeConv.activeAttendanceContext.loteCodigo}`
                          : ''}
                      </span>
                    </div>
                  )}
                </div>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                {onScheduleFromConversation && (
                  <button
                    type="button"
                    data-testid="inbox-schedule-appointment-btn"
                    onClick={() => {
                      const lastClientMsg = [...activeConv.messages]
                        .reverse()
                        .find((m) => m.sender === 'cliente');
                      onScheduleFromConversation({
                        contactId: activeContact.id,
                        contactName: activeContact.name,
                        contactPhone: activeContact.phone,
                        conversationId: activeConv.id,
                        sector: activeConv.assignedSector,
                        sourceExcerpt: lastClientMsg?.body?.slice(0, 140),
                      });
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-teal-300 dark:border-teal-500/45 bg-teal-50 dark:bg-teal-500/15 px-3 py-1.5 text-xs font-bold text-teal-800 dark:text-teal-300 hover:bg-teal-100 dark:hover:bg-teal-500/25 transition cursor-pointer whitespace-nowrap"
                  >
                    <CalendarPlus className="h-3.5 w-3.5" />
                    <span>Agendar</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={handleToggleStatus}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111A2E] px-3 py-1.5 text-xs font-bold text-slate-700 dark:text-slate-200 hover:border-teal-400 dark:hover:border-teal-500/60 transition cursor-pointer shrink-0 whitespace-nowrap"
                >
                {activeConv.status === 'aberta' ? (
                  <>
                    <CheckCircle2 className="h-3.5 w-3.5 text-teal-600 dark:text-teal-400" />
                    <span>Finalizar</span>
                  </>
                ) : (
                  <>
                    <RotateCcw className="h-3.5 w-3.5 text-amber-500 dark:text-amber-300" />
                    <span>Reabrir</span>
                  </>
                )}
              </button>
              </div>
            </div>

            {/* First-Contact Interactive Buttons Banner (never-messaged contacts) */}
            {activeIsFirstContact && !activeContact.optedOut && (
              <div
                data-testid="crm-first-contact-banner"
                className="px-4 py-2.5 bg-teal-50/90 dark:bg-teal-950/35 border-b border-teal-200 dark:border-teal-500/30 flex flex-wrap items-center justify-between gap-2 text-xs"
              >
                <div className="flex items-center gap-2 text-teal-900 dark:text-teal-200 font-semibold min-w-0">
                  <Sparkles className="h-4 w-4 text-teal-600 dark:text-teal-400 shrink-0" />
                  <span>
                    Primeiro contato — você ainda não enviou mensagem para{' '}
                    <strong>{activeContact.name.split(' ')[0]}</strong>.
                  </span>
                </div>
                <button
                  type="button"
                  data-testid="crm-apply-first-contact-buttons"
                  onClick={handleApplyFirstContactTemplate}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-teal-600 dark:bg-teal-500 px-3 py-1.5 text-[11px] font-extrabold text-white dark:text-slate-950 hover:bg-teal-700 dark:hover:bg-teal-400 transition cursor-pointer whitespace-nowrap shrink-0"
                >
                  <LayoutGrid className="h-3.5 w-3.5" />
                  <span>Aplicar botões (Grupo · Continuar · Sair)</span>
                </button>
              </div>
            )}

            {/* Contact Opted-Out Banner */}
            {activeContact.optedOut && (
              <div
                data-testid="crm-contact-opted-out-banner"
                className="px-4 py-2.5 bg-rose-50 dark:bg-rose-950/35 border-b border-rose-200 dark:border-rose-500/35 flex flex-wrap items-center justify-between gap-2 text-xs"
              >
                <div className="flex items-center gap-2 text-rose-800 dark:text-rose-200 font-semibold">
                  <Ban className="h-4 w-4 text-rose-600 dark:text-rose-400 shrink-0" />
                  <span>
                    Este contato escolheu <strong>Sair</strong> e foi removido de disparos automáticos.
                  </span>
                </div>
                <button
                  type="button"
                  data-testid="crm-reactivate-contact-btn"
                  onClick={handleReactivateContact}
                  className="inline-flex items-center gap-1 rounded-lg border border-rose-300 dark:border-rose-500/45 bg-white dark:bg-rose-950/60 px-2.5 py-1 text-[11px] font-bold text-rose-700 dark:text-rose-200 hover:bg-rose-100 dark:hover:bg-rose-900/50 transition cursor-pointer whitespace-nowrap"
                >
                  <UserCheck className="h-3.5 w-3.5" />
                  <span>Reativar contato</span>
                </button>
              </div>
            )}

            {/* Honest WhatsApp Connection Banner when disconnected */}
            {!whatsappConnected && (
              <div className="px-4 py-2 bg-slate-50 dark:bg-[#0B1120] border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600 dark:text-slate-300">
                <span>
                  WhatsApp desconectado — mensagens serão salvas no CRM até parear via QR Code.
                </span>
                <div className="inline-flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => {
                      void onRefreshWhatsappStatus();
                    }}
                    className="inline-flex items-center gap-1 font-semibold text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white cursor-pointer whitespace-nowrap"
                  >
                    <RefreshCw className="h-3 w-3" />
                    <span>Verificar status</span>
                  </button>
                  <button
                    type="button"
                    onClick={onOpenWhatsappConnect}
                    className="inline-flex items-center gap-1 font-bold text-teal-700 dark:text-teal-400 hover:underline cursor-pointer whitespace-nowrap"
                  >
                    <QrCode className="h-3 w-3" />
                    <span>Conectar QR Code</span>
                  </button>
                </div>
              </div>
            )}

            {/* Messages Feed */}
            <div
              className="flex-1 overflow-y-auto p-4 space-y-3 bg-slate-50/70 dark:bg-[#0B1120]"
              data-testid="crm-chat-messages"
            >
              {activeConv.messages.length === 0 ? (
                <div className="py-10 text-center space-y-2">
                  <p className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                    Nenhuma mensagem trocada ainda com {activeContact.name}.
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Use os botões interativos (Entrar no Grupo, Continuar, Sair) para um primeiro contato profissional.
                  </p>
                </div>
              ) : (
                activeConv.messages.map((msg) => {
                  const isClient = msg.sender === 'cliente';
                  const hasWaError = !isClient && !msg.whatsappDelivered && Boolean(msg.whatsappError);
                  const msgButtons = msg.buttons || [];
                  return (
                    <div
                      key={msg.id}
                      className={`flex ${isClient ? 'justify-start' : 'justify-end'}`}
                    >
                      <div
                        className={`max-w-[84%] rounded-xl px-3.5 py-2.5 text-xs leading-relaxed border ${
                          isClient
                            ? 'bg-white dark:bg-[#131F35] border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100'
                            : hasWaError
                              ? 'bg-rose-50 dark:bg-[#2A141A] border-rose-300 dark:border-rose-500/45 text-slate-900 dark:text-slate-100'
                              : 'bg-teal-50/95 dark:bg-[#0F2C30] border-teal-200 dark:border-teal-500/35 text-slate-900 dark:text-slate-100'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-4 mb-1 text-[10px] text-slate-500 dark:text-slate-400">
                          <span className="font-bold text-slate-700 dark:text-slate-200">
                            {msg.senderName}
                          </span>
                          <span className="font-mono-num inline-flex items-center gap-1">
                            {formatTimeHm(msg.createdAtIso)}
                            {!isClient && msg.whatsappDelivered && (
                              <span
                                title="Entregue no WhatsApp"
                                className="inline-flex items-center gap-0.5 text-teal-600 dark:text-teal-400"
                              >
                                <CheckCheck className="h-3 w-3" />
                              </span>
                            )}
                          </span>
                        </div>
                        <p className="whitespace-pre-wrap">{msg.body}</p>

                        {/* Interactive Message Buttons inside Bubble */}
                        {msgButtons.length > 0 && (
                          <div
                            data-testid="crm-msg-interactive-buttons"
                            className="mt-2.5 pt-2 border-t border-slate-200/80 dark:border-white/10 space-y-1.5"
                          >
                            <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                              Opções interativas (clique para testar/registrar)
                            </div>
                            <div className="flex flex-wrap gap-1.5">
                              {msgButtons.map((btn) => {
                                const isChosen = msg.clickedButtonId === btn.id;
                                return (
                                  <button
                                    key={btn.id}
                                    type="button"
                                    data-testid={`crm-msg-btn-${btn.action}`}
                                    onClick={() => handleMessageButtonClick(msg, btn)}
                                    className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11px] font-bold transition cursor-pointer ${getInteractiveButtonClasses(
                                      btn,
                                      isChosen,
                                    )}`}
                                  >
                                    {renderButtonActionIcon(btn.action, 'h-3.5 w-3.5 shrink-0')}
                                    <span>{btn.label}</span>
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        )}

                        {hasWaError && (
                          <div className="mt-2 pt-1.5 border-t border-rose-200 dark:border-rose-500/30 flex items-center justify-between gap-2 text-[10px] text-rose-700 dark:text-rose-200">
                            <span className="inline-flex items-center gap-1">
                              <AlertCircle className="h-3 w-3 shrink-0" />
                              <span>{msg.whatsappError}</span>
                            </span>
                            <button
                              type="button"
                              disabled={retryingMsgId === msg.id}
                              onClick={() => handleRetryMessage(msg)}
                              className="shrink-0 font-bold text-teal-700 dark:text-teal-300 hover:underline cursor-pointer"
                            >
                              {retryingMsgId === msg.id ? 'Reenviando...' : 'Reenviar'}
                            </button>
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            {/* Message Composer */}
            <form
              onSubmit={handleSendMessage}
              className="p-3 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0E1729] space-y-2.5"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  {activeAiAgent && (
                    <button
                      type="button"
                      disabled={aiLoading}
                      onClick={handleAiReply}
                      data-testid="crm-inbox-ai-suggest-btn"
                      className="inline-flex items-center gap-1.5 rounded-lg border border-teal-200 dark:border-teal-500/40 bg-teal-50 dark:bg-teal-500/12 px-2.5 py-1 text-[11px] font-bold text-teal-800 dark:text-teal-300 hover:bg-teal-100 dark:hover:bg-teal-500/22 transition cursor-pointer disabled:opacity-50"
                    >
                      {aiLoading ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Bot className="h-3.5 w-3.5" />
                      )}
                      <span>Sugerir com {activeAiAgent.name.split('—')[0].trim()}</span>
                    </button>
                  )}

                  <button
                    type="button"
                    data-testid="crm-toggle-buttons-composer"
                    aria-expanded={buttonsDrawerOpen}
                    onClick={() => setButtonsDrawerOpen((open) => !open)}
                    className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-bold transition cursor-pointer ${
                      buttonsDrawerOpen || attachedButtons.length > 0
                        ? 'border-teal-400 dark:border-teal-500/60 bg-teal-50 dark:bg-teal-500/18 text-teal-800 dark:text-teal-200'
                        : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#111A2E] text-slate-700 dark:text-slate-300 hover:border-teal-400'
                    }`}
                  >
                    <LayoutGrid className="h-3.5 w-3.5" />
                    <span>
                      Botões{attachedButtons.length > 0 ? ` (${attachedButtons.length})` : ''}
                    </span>
                  </button>

                  {availableWhatsappAccounts.length > 0 && (
                    <label
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#111A2E] px-2 py-1 text-[11px] font-semibold text-slate-700 dark:text-slate-200"
                      title="Escolher qual conta de WhatsApp envia esta mensagem"
                    >
                      <Smartphone className="h-3 w-3 text-teal-600 dark:text-teal-400 shrink-0" />
                      <select
                        data-testid="inbox-whatsapp-account-select"
                        aria-label="WhatsApp de envio"
                        value={effectiveAccountId}
                        onChange={(e) => setManualAccountId(e.target.value)}
                        className="bg-transparent text-[11px] font-bold text-slate-800 dark:text-slate-100 focus:outline-none cursor-pointer max-w-[190px]"
                      >
                        {availableWhatsappAccounts.map((acc) => (
                          <option
                            key={acc.accountId}
                            value={acc.accountId}
                            className="bg-white dark:bg-[#111A2E] text-slate-900 dark:text-slate-100"
                          >
                            {acc.label}
                            {acc.connected ? ' (Ativo)' : ''}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
                </div>

                <span className="text-[10px] text-slate-500 dark:text-slate-400">
                  {whatsappConnected
                    ? 'Envio real ativo via WhatsApp · Enter envia'
                    : 'Enter para enviar'}
                </span>
              </div>

              {buttonsDrawerOpen && (
                <div className="max-h-[250px] overflow-y-auto pr-0.5">
                  <CrmMessageButtonsComposer
                    compact
                    buttons={attachedButtons}
                    onChange={setAttachedButtons}
                    onApplyPresetMessage={(suggested) => {
                      if (!draftMessage.trim() && activeContact) {
                        setDraftMessage(
                          buildFirstContactMessageForRecipient(suggested, activeContact.name),
                        );
                      }
                    }}
                  />
                </div>
              )}

              <div className="flex items-end gap-2">
                <textarea
                  rows={2}
                  value={draftMessage}
                  onChange={(e) => setDraftMessage(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault();
                      handleSendMessage();
                    }
                  }}
                  placeholder={
                    activeIsFirstContact
                      ? 'Escreva a mensagem de 1º contato ou clique em "Aplicar botões"...'
                      : whatsappConnected
                        ? 'Digite sua mensagem para enviar pelo WhatsApp...'
                        : 'Digite sua mensagem...'
                  }
                  data-testid="crm-chat-input"
                  className="flex-1 resize-none rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-3 py-2 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:border-teal-500 focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={sending || !draftMessage.trim()}
                  data-testid="crm-chat-send-btn"
                  className="inline-flex items-center gap-1.5 rounded-lg bg-teal-600 dark:bg-teal-500 px-4 py-2.5 text-xs font-extrabold text-white dark:text-slate-950 hover:bg-teal-700 dark:hover:bg-teal-400 transition cursor-pointer disabled:opacity-50 shrink-0"
                >
                  {sending ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Send className="h-3.5 w-3.5" />
                  )}
                  <span>Enviar</span>
                </button>
              </div>
            </form>
          </>
        )}
      </div>

      {/* Column 3: Compact Contact & Deal Summary */}
      <div className="lg:col-span-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111A2E] p-4 space-y-4 h-fit">
        {!activeContact ? (
          <div className="text-xs text-slate-500 dark:text-slate-400">
            Dados do contato aparecerão aqui.
          </div>
        ) : (
          <>
            <div className="space-y-1 pb-3 border-b border-slate-200 dark:border-slate-800">
              <div className="flex items-center justify-between gap-2">
                <div className="text-xs font-extrabold text-slate-900 dark:text-slate-100 truncate">
                  {activeContact.name}
                </div>
                {activeIsFirstContact && (
                  <span className="text-[10px] font-bold text-teal-700 dark:text-teal-300 shrink-0">
                    1º contato
                  </span>
                )}
              </div>
              {activeContact.company && (
                <div className="text-[11px] text-slate-600 dark:text-slate-400">
                  {activeContact.company}
                </div>
              )}
              <div className="font-mono-num text-[11px] font-semibold text-teal-700 dark:text-teal-400 pt-1">
                {activeContact.phone || 'Sem WhatsApp'}
              </div>
              {activeContact.email && (
                <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                  {activeContact.email}
                </div>
              )}
              {activeContact.optedOut && (
                <div className="pt-1.5 text-[11px] font-bold text-rose-600 dark:text-rose-400">
                  Status: Opt-out (clicou em Sair)
                </div>
              )}
            </div>

            {activeDeal && (
              <div className="space-y-2 pb-3 border-b border-slate-200 dark:border-slate-800">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="font-bold text-slate-600 dark:text-slate-400">
                    Negócio no Funil
                  </span>
                  <span className="font-mono-num font-extrabold text-teal-700 dark:text-teal-400">
                    {brl(activeDeal.value)}/mês
                  </span>
                </div>
                <div className="text-xs font-bold text-slate-900 dark:text-slate-100">
                  {activeDeal.title}
                </div>
                <label className="block text-[11px] text-slate-600 dark:text-slate-400">
                  Etapa atual
                  <select
                    value={activeDeal.stageId}
                    onChange={(e) => handleMoveDealStage(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100 focus:border-teal-500 focus:outline-none"
                  >
                    {crmState.stages.map((st) => (
                      <option key={st.id} value={st.id}>
                        {st.name}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
            )}

            <label className="block space-y-1.5">
              <span className="text-[11px] font-bold text-slate-600 dark:text-slate-400">
                Observações do Lead
              </span>
              <textarea
                rows={4}
                value={activeContact.notes}
                onChange={(e) => handleUpdateNotes(e.target.value)}
                placeholder="Anote detalhes importantes do cliente..."
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] p-2.5 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:border-teal-500 focus:outline-none"
              />
            </label>
          </>
        )}
      </div>
    </div>
  );
};
