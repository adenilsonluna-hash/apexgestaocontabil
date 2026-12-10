import { FormEvent, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  ArrowRight,
  BookOpen,
  CheckCircle2,
  Copy,
  Headphones,
  LifeBuoy,
  Mail,
  MessageCircle,
  MessageSquarePlus,
  MonitorPlay,
  PlayCircle,
  Search,
  Settings,
  ShieldCheck,
  SlidersHorizontal,
} from 'lucide-react';
import {
  buildOfficeMailtoHref,
  normalizeBrazilianWhatsappHref,
} from '../utils/documentSignaturePipeline';
import {
  AppState,
  MainView,
  SupportSubView,
  SupportTicket,
  SupportTicketCategory,
  SupportTicketPriority,
  SupportTicketStatus,
  SystemModuleKey,
  TutorialItem,
  TutorialScope,
  UserRole,
} from '../types/apex';
import { getClientName } from '../utils/finance';
import { formatDate, todayIso } from '../utils/format';
import {
  buildSystemDiagnostics,
  createSupportTicket,
  SUPPORT_CATEGORY_LABELS,
  SUPPORT_PRIORITY_LABELS,
  SUPPORT_STATUS_LABELS,
  transitionSupportTicket,
} from '../utils/support';
import {
  resolveVisibleOfficeTutorials,
  syncClientTutorialConfigWithCatalog,
  TUTORIAL_SCOPE_META,
  TUTORIAL_SCOPE_ORDER,
} from '../utils/tutorialCatalog';
import { isAuditorMaster } from '../utils/teamAccess';
import { Modal } from '../components/Modal';
import { KpiCard, StatusLabel } from '../components/StatusBadge';
import { TutorialAccessManagerPanel } from '../components/TutorialAccessManagerPanel';
import { TutorialInteractiveModal } from '../components/TutorialInteractiveModal';
import { VoiceFormButton } from '../components/VoiceFormButton';
import type { VoiceAppliedResult, VoiceFormContext } from '../types/voiceForm';
import { buildClientEntityRecords } from '../utils/voiceFormEngine';

interface SupportViewProps {
  state: AppState;
  currentUserName: string;
  currentUserRole?: UserRole;
  allowedSystemModules?: SystemModuleKey[];
  isCompanyRestricted?: boolean;
  hasDriveConnected: boolean;
  requestedSubTab?: SupportSubView;
  onUpdateState: (updater: (prev: AppState) => AppState, auditAction?: string) => void;
  onNavigateModule: (view: MainView) => void;
  onNotify: (msg: string, isOk?: boolean) => void;
}

const TICKET_STATUS_TONE: Record<SupportTicketStatus, 'warning' | 'neutral' | 'success'> = {
  aberto: 'warning',
  em_atendimento: 'neutral',
  resolvido: 'success',
};

export function SupportView({
  state,
  currentUserName,
  currentUserRole = 'auditor',
  allowedSystemModules = [],
  isCompanyRestricted = false,
  hasDriveConnected,
  requestedSubTab,
  onUpdateState,
  onNavigateModule,
  onNotify,
}: SupportViewProps) {
  const today = todayIso();
  const isMaster = isAuditorMaster(currentUserRole) && !isCompanyRestricted;
  const [subTab, setSubTab] = useState<SupportSubView>(requestedSubTab || 'ajuda');
  const [guideSearch, setGuideSearch] = useState('');
  const [scopeFilter, setScopeFilter] = useState<TutorialScope | 'todos'>('todos');
  const [moduleFilter, setModuleFilter] = useState<string>('todos');
  const [activeTutorial, setActiveTutorial] = useState<TutorialItem | null>(null);
  const [quickDoubtMessage, setQuickDoubtMessage] = useState('');

  // Resolve office direct contact channels (WhatsApp + Email)
  const officeName = state.config.prest.nome || 'Escritório APEX';
  const officeWhatsappRaw = useMemo(() => {
    const directPhone = (state.config.prest.contato || '').trim();
    if (directPhone) return directPhone;
    const connectedLine = (state.crmApex?.whatsappLines || []).find(
      (line) => (line.connectionStatus === 'connected' || line.active) && line.phoneNumber,
    );
    return connectedLine?.phoneNumber || state.crmApex?.connection?.phoneNumber || '';
  }, [state.config.prest.contato, state.crmApex]);
  const officeEmail = (state.config.prest.email || '').trim();
  const composedWhatsappText = useMemo(() => {
    const doubt = quickDoubtMessage.trim();
    if (doubt) {
      return `Olá ${officeName}! Estou com uma dúvida: ${doubt}`;
    }
    return `Olá ${officeName}! Gostaria de tirar uma dúvida com a equipe de atendimento.`;
  }, [officeName, quickDoubtMessage]);
  const whatsappHref = useMemo(
    () => normalizeBrazilianWhatsappHref(officeWhatsappRaw, composedWhatsappText),
    [officeWhatsappRaw, composedWhatsappText],
  );
  const emailHref = useMemo(
    () =>
      buildOfficeMailtoHref(
        officeEmail,
        `Dúvida / Atendimento — ${officeName}`,
        quickDoubtMessage.trim()
          ? `Olá equipe ${officeName},\n\nEstou com a seguinte dúvida:\n${quickDoubtMessage.trim()}\n\nAtenciosamente,\n${currentUserName}`
          : `Olá equipe ${officeName},\n\nGostaria de falar com o escritório para tirar uma dúvida.\n\nAtenciosamente,\n${currentUserName}`,
      ),
    [officeEmail, officeName, quickDoubtMessage, currentUserName],
  );

  const handleCopyContact = async (value: string, label: string) => {
    try {
      await navigator.clipboard.writeText(value);
      onNotify(`${label} copiado para a área de transferência.`, true);
    } catch {
      onNotify(`Não foi possível copiar o ${label.toLowerCase()}.`);
    }
  };

  // Support Tickets state
  const [ticketStatusFilter, setTicketStatusFilter] = useState<'' | SupportTicketStatus>('');
  const [newTicketOpen, setNewTicketOpen] = useState(false);
  const [tAssunto, setTAssunto] = useState('');
  const [tCategoria, setTCategoria] = useState<SupportTicketCategory>('duvida');
  const [tPrioridade, setTPrioridade] = useState<SupportTicketPriority>('media');
  const [tClientId, setTClientId] = useState('');
  const [tDescricao, setTDescricao] = useState('');

  const ticketVoiceContext = useMemo<VoiceFormContext>(
    () => ({
      moduleId: 'fale_conosco_chamado',
      moduleTitle: 'Fale Conosco',
      operationLabel: 'Abertura de chamado de atendimento',
      purpose: 'Abrir um chamado de atendimento no Fale Conosco com assunto, categoria, prioridade, empresa e descrição.',
      todayIso: today,
      fields: [
        { key: 'assunto', label: 'Assunto do chamado', type: 'text', required: true },
        {
          key: 'categoria',
          label: 'Módulo / Categoria',
          type: 'select',
          options: Object.entries(SUPPORT_CATEGORY_LABELS).map(([value, label]) => ({
            value,
            label,
          })),
        },
        {
          key: 'prioridade',
          label: 'Prioridade',
          type: 'select',
          options: Object.entries(SUPPORT_PRIORITY_LABELS).map(([value, label]) => ({
            value,
            label,
          })),
        },
        {
          key: 'clientId',
          label: 'Empresa vinculada (opcional)',
          type: 'entity_ref',
          entityGroup: 'clients',
        },
        { key: 'descricao', label: 'Descrição detalhada da solicitação', type: 'textarea', required: true },
      ],
      currentValues: {
        assunto: tAssunto,
        categoria: tCategoria,
        prioridade: tPrioridade,
        clientId: tClientId,
        descricao: tDescricao,
      },
      entities: {
        clients: buildClientEntityRecords(state.c),
      },
    }),
    [today, tAssunto, tCategoria, tPrioridade, tClientId, tDescricao, state.c],
  );

  const handleApplyTicketVoice = (result: VoiceAppliedResult) => {
    const v = result.nextValues;
    const applied = new Set(result.appliedKeys);
    if (applied.has('assunto')) setTAssunto(String(v.assunto || ''));
    if (applied.has('categoria') && typeof v.categoria === 'string' && v.categoria in SUPPORT_CATEGORY_LABELS) {
      setTCategoria(v.categoria as SupportTicketCategory);
    }
    if (applied.has('prioridade') && typeof v.prioridade === 'string' && v.prioridade in SUPPORT_PRIORITY_LABELS) {
      setTPrioridade(v.prioridade as SupportTicketPriority);
    }
    if (applied.has('clientId')) setTClientId(String(v.clientId || ''));
    if (applied.has('descricao')) setTDescricao(String(v.descricao || ''));
  };

  const [detailTicket, setDetailTicket] = useState<SupportTicket | null>(null);
  const [procStatus, setProcStatus] = useState<SupportTicketStatus>('aberto');
  const [procReply, setProcReply] = useState('');

  useEffect(() => {
    if (requestedSubTab) {
      setSubTab(requestedSubTab);
    }
  }, [requestedSubTab]);

  const tickets = state.supportTickets || [];

  const officeHelpResolved = useMemo(
    () =>
      resolveVisibleOfficeTutorials({
        userRole: currentUserRole,
        allowedSystemModules,
        isCompanyRestricted,
        scopeFilter,
        moduleFilter,
        search: guideSearch,
      }),
    [
      currentUserRole,
      allowedSystemModules,
      isCompanyRestricted,
      scopeFilter,
      moduleFilter,
      guideSearch,
    ],
  );

  const pendingClientsReviewCount = useMemo(() => {
    if (!isMaster) return 0;
    return (state.c || []).filter((client) => {
      if (!client.tutorialAccess) return false;
      const synced = syncClientTutorialConfigWithCatalog(
        client.tutorialAccess,
        client,
        state.config.padrao,
      );
      return synced.pendingNewTutorials.length > 0;
    }).length;
  }, [isMaster, state.c, state.config.padrao]);

  const activeTutorialModule = useMemo(
    () =>
      activeTutorial
        ? officeHelpResolved.modules.find((m) => m.id === activeTutorial.moduleId) || null
        : null,
    [activeTutorial, officeHelpResolved.modules],
  );

  const filteredTickets = useMemo(() => {
    return tickets
      .filter((t) => !ticketStatusFilter || t.status === ticketStatusFilter)
      .sort((a, b) => b.criadoEm.localeCompare(a.criadoEm));
  }, [tickets, ticketStatusFilter]);

  const diagnostics = useMemo(
    () => buildSystemDiagnostics(state, { hasDriveConnected, refToday: today }),
    [state, hasDriveConnected, today],
  );

  const openCount = tickets.filter((t) => t.status === 'aberto').length;
  const inProgressCount = tickets.filter((t) => t.status === 'em_atendimento').length;
  const resolvedCount = tickets.filter((t) => t.status === 'resolvido').length;

  const handleCreateTicket = (e: FormEvent) => {
    e.preventDefault();
    if (!tAssunto.trim() || !tDescricao.trim()) {
      onNotify('Preencha assunto e descrição do chamado.');
      return;
    }
    const created = createSupportTicket({
      assunto: tAssunto,
      categoria: tCategoria,
      prioridade: tPrioridade,
      descricao: tDescricao,
      clientId: tClientId || undefined,
      solicitante: currentUserName,
      existingCount: tickets.length,
      today,
    });
    onUpdateState(
      (prev) => ({
        ...prev,
        supportTickets: [created, ...(prev.supportTickets || [])],
      }),
      `Abriu chamado de suporte ${created.protocolo} — ${created.assunto}`,
    );
    setNewTicketOpen(false);
    setTAssunto('');
    setTDescricao('');
    setTClientId('');
    onNotify(`Chamado ${created.protocolo} registrado com sucesso.`, true);
  };

  const handleOpenDetailTicket = (ticket: SupportTicket) => {
    setDetailTicket(ticket);
    setProcStatus(ticket.status);
    setProcReply(ticket.respostaSuporte || '');
  };

  const handleSaveTicketTransition = (e: FormEvent) => {
    e.preventDefault();
    if (!detailTicket) return;
    onUpdateState(
      (prev) => ({
        ...prev,
        supportTickets: transitionSupportTicket(prev.supportTickets || [], detailTicket.id, {
          status: procStatus,
          respostaSuporte: procReply,
          today,
        }),
      }),
      `Atualizou chamado ${detailTicket.protocolo} → ${SUPPORT_STATUS_LABELS[procStatus]}`,
    );
    setDetailTicket(null);
    onNotify(`Chamado ${detailTicket.protocolo} atualizado.`, true);
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-extrabold tracking-tight">Fale Conosco</h2>
          <p className="text-xs text-[#4B5A73] dark:text-[#B3BFD3]">
            Fale diretamente com o escritório APEX pelo WhatsApp ou e-mail cadastrado, consulte guias rápidos dos módulos ou acompanhe chamados.
          </p>
        </div>

        <div className="inline-flex flex-wrap gap-1 rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F1F3F9] dark:bg-[#17263F] p-1">
          {(
            [
              ['ajuda', 'Central de Ajuda'],
              ...(isMaster
                ? ([
                    [
                      'gerenciar_tutoriais',
                      pendingClientsReviewCount > 0
                        ? `Gerenciar Tutoriais (${pendingClientsReviewCount} pend.)`
                        : 'Gerenciar Tutoriais',
                    ],
                  ] as const)
                : []),
              ['chamados', `Chamados (${tickets.length})`],
              ['diagnostico', 'Diagnóstico do Sistema'],
            ] as ReadonlyArray<readonly [SupportSubView, string]>
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              data-testid={`support-subtab-${id}`}
              onClick={() => setSubTab(id)}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer whitespace-nowrap shrink-0 ${
                subTab === id
                  ? 'bg-white dark:bg-[#111F36] text-[#0B1F40] dark:text-[#F1F3F8] shadow-xs'
                  : 'text-[#4B5A73] dark:text-[#B3BFD3] hover:text-[#0B1F40] dark:hover:text-white'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* DIRECT CONTACT BANNER: WHATSAPP APEX + REGISTERED EMAIL */}
      {subTab !== 'gerenciar_tutoriais' && (
      <section
        data-testid="fale-conosco-direct-contact"
        className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] p-4 sm:p-5 space-y-4"
      >
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#EEF2F7] dark:border-[#1E2E4A] pb-3.5">
          <div>
            <h3 className="text-sm font-extrabold text-[#0B1F40] dark:text-[#F1F3F8]">
              Atendimento Direto — {officeName}
            </h3>
            <p className="text-xs text-[#4B5A73] dark:text-[#B3BFD3] mt-0.5">
              Em caso de dúvida, envie sua mensagem diretamente para o WhatsApp oficial ou para o e-mail cadastrado do escritório.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigateModule('configuracoes')}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#E0E4EC] dark:border-[#22314D] bg-[#F8FAFD] dark:bg-[#0D1A2E] px-2.5 py-1.5 text-[11px] font-bold text-[#4B5A73] dark:text-[#B3BFD3] hover:text-[#0B1F40] dark:hover:text-white cursor-pointer"
          >
            <Settings className="h-3.5 w-3.5" />
            Editar contatos do escritório
          </button>
        </div>

        <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
          Escreva sua dúvida (opcional — já vai preenchida ao clicar em WhatsApp ou E-mail)
          <input
            type="text"
            data-testid="fale-conosco-doubt-input"
            value={quickDoubtMessage}
            onChange={(e) => setQuickDoubtMessage(e.target.value)}
            placeholder="Ex.: Preciso de ajuda com emissão de recibo, certificado digital ou guia mensal..."
            className="mt-1.5 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3.5 py-2 text-sm font-normal text-[#0B1F40] dark:text-[#F1F3F8]"
          />
        </label>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
          {/* WhatsApp Direct Card */}
          <div
            data-testid="fale-conosco-whatsapp-card"
            className="rounded-xl border border-[#0E7A4F]/25 dark:border-[#34D399]/25 bg-[#F4FBF7] dark:bg-[#0D211B] p-4 flex flex-col justify-between gap-3"
          >
            <div className="flex items-start gap-3">
              <div className="h-10 w-10 rounded-xl bg-[#0E7A4F] text-white flex items-center justify-center shrink-0">
                <MessageCircle className="h-5 w-5" />
              </div>
              <div className="min-w-0">
                <div className="text-xs font-extrabold uppercase tracking-wider text-[#0E7A4F] dark:text-[#34D399]">
                  WhatsApp do Escritório APEX
                </div>
                <div className="text-sm font-extrabold text-[#0B1F40] dark:text-[#F1F3F8] font-mono-num mt-0.5 truncate">
                  {officeWhatsappRaw || 'Número não cadastrado'}
                </div>
                <p className="text-[11px] text-[#4B5A73] dark:text-[#A3C2B6] mt-0.5">
                  Atendimento rápido direto no WhatsApp oficial do escritório.
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {whatsappHref ? (
                <a
                  href={whatsappHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  data-testid="fale-conosco-whatsapp-link"
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#0E7A4F] hover:bg-[#0B6641] text-white px-4 py-2 text-xs font-bold transition"
                >
                  <MessageCircle className="h-3.5 w-3.5" />
                  Chamar no WhatsApp
                </a>
              ) : (
                <button
                  type="button"
                  onClick={() => onNavigateModule('configuracoes')}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#0E7A4F] text-white px-4 py-2 text-xs font-bold cursor-pointer"
                >
                  Cadastrar WhatsApp nas Configurações
                </button>
              )}

              {officeWhatsappRaw && (
                <button
                  type="button"
                  onClick={() => void handleCopyContact(officeWhatsappRaw, 'WhatsApp')}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-[#0E7A4F]/30 bg-white dark:bg-[#111F36] px-3 py-2 text-xs font-bold text-[#0E7A4F] dark:text-[#34D399] hover:border-[#0E7A4F] cursor-pointer"
                >
                  <Copy className="h-3.5 w-3.5" />
                  Copiar número
                </button>
              )}
            </div>
          </div>

          {/* Email Direct Card */}
          <div
            data-testid="fale-conosco-email-card"
            className="rounded-xl border border-[#0B1F40]/20 dark:border-[#D4A437]/25 bg-[#F6F8FC] dark:bg-[#0D1A2E] p-4 flex flex-col justify-between gap-3"
          >
            <div className="flex items-start gap-3">
              <div className="h-10 w-10 rounded-xl bg-[#0B1F40] dark:bg-[#D4A437] text-white dark:text-[#1A1305] flex items-center justify-center shrink-0">
                <Mail className="h-5 w-5" />
              </div>
              <div className="min-w-0">
                <div className="text-xs font-extrabold uppercase tracking-wider text-[#8C6A12] dark:text-[#D4A437]">
                  E-mail Cadastrado do Escritório
                </div>
                <div className="text-sm font-extrabold text-[#0B1F40] dark:text-[#F1F3F8] mt-0.5 truncate">
                  {officeEmail || 'E-mail não cadastrado'}
                </div>
                <p className="text-[11px] text-[#4B5A73] dark:text-[#B3BFD3] mt-0.5">
                  Ideal para envio de dúvidas detalhadas, documentos ou solicitações formais.
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {emailHref ? (
                <a
                  href={emailHref}
                  data-testid="fale-conosco-email-link"
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#0B1F40] dark:bg-[#D4A437] text-white dark:text-[#1A1305] px-4 py-2 text-xs font-bold hover:brightness-110 transition"
                >
                  <Mail className="h-3.5 w-3.5" />
                  Enviar E-mail
                </a>
              ) : (
                <button
                  type="button"
                  onClick={() => onNavigateModule('configuracoes')}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#0B1F40] dark:bg-[#D4A437] text-white dark:text-[#1A1305] px-4 py-2 text-xs font-bold cursor-pointer"
                >
                  Cadastrar E-mail nas Configurações
                </button>
              )}

              {officeEmail && (
                <button
                  type="button"
                  onClick={() => void handleCopyContact(officeEmail, 'E-mail')}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-[#CBD5E1] dark:border-[#2A3E61] bg-white dark:bg-[#111F36] px-3 py-2 text-xs font-bold text-[#0B1F40] dark:text-[#F1F3F8] hover:border-[#0B1F40] dark:hover:border-[#D4A437] cursor-pointer"
                >
                  <Copy className="h-3.5 w-3.5" />
                  Copiar e-mail
                </button>
              )}
            </div>
          </div>
        </div>
      </section>
      )}

      {/* TAB 1: CENTRAL DE AJUDA MODULAR (4 ESCOPOS + PERMISSÕES DO ESCRITÓRIO) */}
      {subTab === 'ajuda' && (
        <div data-testid="office-help-center" className="space-y-4">
          <div className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] p-3.5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="relative flex-1 min-w-[240px]">
                <Search className="h-4 w-4 absolute left-3 top-1/2 -translate-y-1/2 text-[#7D8B9F]" />
                <input
                  type="search"
                  data-testid="office-help-search"
                  value={guideSearch}
                  onChange={(e) => setGuideSearch(e.target.value)}
                  placeholder="Buscar tutorial por módulo, funcionalidade ou passo (ex.: livros, XML, fornecedores, auditoria)..."
                  className="w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] pl-9 pr-3 py-2 text-sm"
                />
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {isMaster && (
                  <button
                    type="button"
                    onClick={() => setSubTab('gerenciar_tutoriais')}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-[#CBD5E1] dark:border-[#2A3E61] bg-[#F6F9FD] dark:bg-[#0D1A2E] text-[#0B1F40] dark:text-[#F1F3F8] px-3.5 py-2 text-xs font-bold hover:border-[#0B1F40] dark:hover:border-[#D4A437] cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <SlidersHorizontal className="h-3.5 w-3.5" />
                    <span>Controlar tutoriais dos clientes</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => {
                    setSubTab('chamados');
                    setNewTicketOpen(true);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#0B1F40] dark:bg-[#D4A437] text-white dark:text-[#1A1305] px-4 py-2 text-xs font-bold hover:brightness-110 cursor-pointer whitespace-nowrap shrink-0"
                >
                  <MessageSquarePlus className="h-3.5 w-3.5" />
                  <span>Abrir chamado</span>
                </button>
              </div>
            </div>

            {/* Scope segmented filter + module dropdown */}
            <div className="flex flex-wrap items-center justify-between gap-2.5 pt-2 border-t border-[#EEF2F7] dark:border-[#1E2E4A]">
              <div className="inline-flex flex-wrap gap-1 rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] p-1">
                <button
                  type="button"
                  onClick={() => {
                    setScopeFilter('todos');
                    setModuleFilter('todos');
                  }}
                  className={`px-2.5 py-1 rounded-lg text-xs font-bold transition cursor-pointer whitespace-nowrap ${
                    scopeFilter === 'todos'
                      ? 'bg-white dark:bg-[#111F36] text-[#0B1F40] dark:text-[#F1F3F8] shadow-xs'
                      : 'text-[#4B5A73] dark:text-[#B3BFD3]'
                  }`}
                >
                  Todos ({officeHelpResolved.tutorials.length})
                </button>
                {TUTORIAL_SCOPE_ORDER.filter((sc) =>
                  isCompanyRestricted
                    ? sc === 'area_cliente' || sc === 'compartilhado'
                    : true,
                ).map((sc) => (
                  <button
                    key={sc}
                    type="button"
                    data-testid={`office-help-scope-${sc}`}
                    onClick={() => {
                      setScopeFilter(sc);
                      setModuleFilter('todos');
                    }}
                    className={`px-2.5 py-1 rounded-lg text-xs font-bold transition cursor-pointer whitespace-nowrap ${
                      scopeFilter === sc
                        ? 'bg-white dark:bg-[#111F36] text-[#0B1F40] dark:text-[#F1F3F8] shadow-xs'
                        : 'text-[#4B5A73] dark:text-[#B3BFD3]'
                    }`}
                  >
                    {TUTORIAL_SCOPE_META[sc].tituloCurto}
                  </button>
                ))}
              </div>

              <select
                aria-label="Filtrar por módulo"
                value={moduleFilter}
                onChange={(e) => setModuleFilter(e.target.value)}
                className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-1.5 text-xs font-bold text-[#0B1F40] dark:text-[#F1F3F8]"
              >
                <option value="todos">Todos os módulos autorizados</option>
                {officeHelpResolved.modules.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.titulo}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* 4-Scope Grouped Modules & Tutorials */}
          {officeHelpResolved.tutorials.length === 0 ? (
            <div className="rounded-xl border border-dashed border-[#CBD5E1] dark:border-[#22314D] bg-white dark:bg-[#111F36] p-8 text-center text-sm text-[#4B5A73] dark:text-[#B3BFD3]">
              Nenhum tutorial encontrado para os filtros aplicados ou para os módulos liberados ao seu perfil.
            </div>
          ) : (
            <div className="space-y-6">
              {TUTORIAL_SCOPE_ORDER.map((scope) => {
                const scopeModules = officeHelpResolved.modules.filter((m) => m.scope === scope);
                const scopeTutorials = officeHelpResolved.tutorials.filter((t) => t.scope === scope);
                if (scopeTutorials.length === 0) return null;
                const scopeMeta = TUTORIAL_SCOPE_META[scope];

                return (
                  <section
                    key={scope}
                    data-testid={`office-help-section-${scope}`}
                    className="space-y-3"
                  >
                    <div className="flex flex-wrap items-baseline justify-between gap-2 pb-1.5 border-b border-[#E0E4EC] dark:border-[#22314D]">
                      <div>
                        <h3 className="text-sm font-extrabold text-[#0B1F40] dark:text-[#F1F3F8]">
                          {scopeMeta.titulo}
                        </h3>
                        <p className="text-xs text-[#4B5A73] dark:text-[#B3BFD3]">
                          {scopeMeta.descricao}
                        </p>
                      </div>
                      <span className="text-xs font-mono-num font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
                        {scopeTutorials.length} tutorial(is)
                        <span aria-hidden="true" className="mx-1.5">·</span>
                        {scopeMeta.clientEligible ? 'Elegível ao Cliente' : 'Exclusivo Escritório'}
                      </span>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      {scopeModules.map((mod) => {
                        const modTutorials = scopeTutorials.filter((t) => t.moduleId === mod.id);
                        if (modTutorials.length === 0) return null;

                        return (
                          <article
                            key={mod.id}
                            className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] p-4 flex flex-col justify-between gap-3"
                          >
                            <div className="space-y-2.5">
                              <div className="flex items-start justify-between gap-2">
                                <div className="min-w-0">
                                  <div className="flex items-center gap-2">
                                    <BookOpen className="h-4 w-4 text-[#8C6A12] dark:text-[#D4A437] shrink-0" />
                                    <h4 className="text-sm font-extrabold text-[#0B1F40] dark:text-[#F1F3F8]">
                                      {mod.titulo}
                                    </h4>
                                  </div>
                                  <p className="text-xs text-[#4B5A73] dark:text-[#B3BFD3] mt-0.5">
                                    {mod.resumo}
                                  </p>
                                </div>
                              </div>

                              <div className="space-y-2">
                                {modTutorials.map((tut) => (
                                  <div
                                    key={tut.id}
                                    className="rounded-xl border border-[#EEF2F7] dark:border-[#1E2E4A] bg-[#F8FAFD] dark:bg-[#0D1A2E] p-3 flex flex-wrap items-center justify-between gap-2"
                                  >
                                    <div className="min-w-0 flex-1">
                                      <div className="text-xs font-extrabold text-[#0B1F40] dark:text-[#F1F3F8]">
                                        {tut.titulo}
                                      </div>
                                      <div className="flex items-center gap-2.5 text-[11px] text-[#4B5A73] dark:text-[#B3BFD3] mt-0.5">
                                        <span className="inline-flex items-center gap-1">
                                          <Headphones className="h-3 w-3 text-[#0E7A4F] dark:text-[#4CC38A]" />
                                          Áudio
                                        </span>
                                        <span className="inline-flex items-center gap-1">
                                          <MonitorPlay className="h-3 w-3 text-[#8C6A12] dark:text-[#D4A437]" />
                                          <span className="font-mono-num">
                                            {tut.passos.length} passos
                                          </span>
                                        </span>
                                        <span className="font-mono-num">{tut.duracaoEstimada}</span>
                                      </div>
                                    </div>

                                    <button
                                      type="button"
                                      data-testid={`open-office-tutorial-${tut.id}`}
                                      onClick={() => setActiveTutorial(tut)}
                                      className="inline-flex items-center gap-1.5 rounded-lg bg-[#0B1F40] dark:bg-[#D4A437] text-white dark:text-[#1A1305] px-2.5 py-1.5 text-[11px] font-extrabold hover:brightness-110 cursor-pointer whitespace-nowrap"
                                    >
                                      <PlayCircle className="h-3.5 w-3.5" />
                                      <span>Iniciar</span>
                                    </button>
                                  </div>
                                ))}
                              </div>
                            </div>

                            {mod.targetMainView && (
                              <div className="pt-2 border-t border-[#E0E4EC] dark:border-[#22314D] flex items-center justify-end">
                                <button
                                  type="button"
                                  onClick={() => onNavigateModule(mod.targetMainView!)}
                                  className="inline-flex items-center gap-1 rounded-lg border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0D192D] px-3 py-1.5 text-xs font-bold text-[#0B1F40] dark:text-[#F1F3F8] hover:border-[#8C6A12] cursor-pointer whitespace-nowrap shrink-0"
                                >
                                  <span>Acessar módulo</span>
                                  <ArrowRight className="h-3 w-3" />
                                </button>
                              </div>
                            )}
                          </article>
                        );
                      })}
                    </div>
                  </section>
                );
              })}
            </div>
          )}

          <TutorialInteractiveModal
            open={Boolean(activeTutorial)}
            tutorial={activeTutorial}
            moduleDef={activeTutorialModule}
            contextLabel={
              activeTutorial ? TUTORIAL_SCOPE_META[activeTutorial.scope].tituloCurto : undefined
            }
            actionLabel={activeTutorialModule?.targetMainView ? 'Acessar módulo' : undefined}
            onAction={
              activeTutorialModule?.targetMainView
                ? () => {
                    const target = activeTutorialModule.targetMainView!;
                    setActiveTutorial(null);
                    onNavigateModule(target);
                  }
                : undefined
            }
            onClose={() => setActiveTutorial(null)}
          />
        </div>
      )}

      {/* TAB 1.5: GERENCIAMENTO DE TUTORIAIS POR EMPRESA (EXCLUSIVO AUDITOR MASTER) */}
      {subTab === 'gerenciar_tutoriais' && (
        <TutorialAccessManagerPanel
          state={state}
          currentUserRole={currentUserRole}
          actorName={currentUserName}
          onUpdateState={onUpdateState}
          onNotify={onNotify}
        />
      )}

      {/* TAB 2: CHAMADOS / TICKETS DE SUPORTE */}
      {subTab === 'chamados' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <KpiCard title="Chamados abertos" value={String(openCount)} accentColor="#B86E00" />
            <KpiCard title="Em atendimento" value={String(inProgressCount)} accentColor="#0B1F40" />
            <KpiCard title="Resolvidos" value={String(resolvedCount)} accentColor="#0E7A4F" />
          </div>

          <section className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] overflow-hidden">
            <div className="px-4 py-3 border-b border-[#E0E4EC] dark:border-[#22314D] flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <LifeBuoy className="h-4 w-4 text-[#8C6A12] dark:text-[#D4A437]" />
                <h3 className="text-sm font-extrabold">Histórico de Chamados e Atendimento</h3>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <select
                  aria-label="Filtrar status do chamado"
                  value={ticketStatusFilter}
                  onChange={(e) => setTicketStatusFilter(e.target.value as '' | SupportTicketStatus)}
                  className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-1.5 text-xs font-semibold"
                >
                  <option value="">Todos os status</option>
                  <option value="aberto">Abertos</option>
                  <option value="em_atendimento">Em atendimento</option>
                  <option value="resolvido">Resolvidos</option>
                </select>
                <button
                  type="button"
                  onClick={() => setNewTicketOpen(true)}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#0B1F40] dark:bg-[#D4A437] text-white dark:text-[#1A1305] px-3.5 py-1.5 text-xs font-bold hover:brightness-110 cursor-pointer whitespace-nowrap"
                >
                  <MessageSquarePlus className="h-3.5 w-3.5" />
                  Novo chamado
                </button>
              </div>
            </div>

            {filteredTickets.length > 0 ? (
              <div className="overflow-x-auto">
                <table className="w-full text-xs border-collapse min-w-[700px]">
                  <thead>
                    <tr className="bg-[#F1F3F9] dark:bg-[#17263F] text-left font-bold uppercase tracking-wider text-[#4B5A73] dark:text-[#B3BFD3]">
                      <th className="px-4 py-2.5">Protocolo</th>
                      <th className="px-4 py-2.5">Assunto / Categoria</th>
                      <th className="px-4 py-2.5">Empresa</th>
                      <th className="px-4 py-2.5">Prioridade</th>
                      <th className="px-4 py-2.5">Situação</th>
                      <th className="px-4 py-2.5">Abertura</th>
                      <th className="px-4 py-2.5 text-right">Ações</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E0E4EC] dark:divide-[#22314D]">
                    {filteredTickets.map((t) => (
                      <tr key={t.id} className="hover:bg-[#F8FAFD] dark:hover:bg-[#17263F]/40">
                        <td className="px-4 py-2.5 font-mono-num font-extrabold whitespace-nowrap">
                          {t.protocolo}
                        </td>
                        <td className="px-4 py-2.5">
                          <div className="font-bold text-[#0B1F40] dark:text-[#F1F3F8]">
                            {t.assunto}
                          </div>
                          <div className="text-[11px] text-[#4B5A73] dark:text-[#B3BFD3]">
                            {SUPPORT_CATEGORY_LABELS[t.categoria]} · Solicitante: {t.solicitante}
                          </div>
                        </td>
                        <td className="px-4 py-2.5">
                          {t.clientId ? getClientName(state.c, t.clientId) : 'Geral do escritório'}
                        </td>
                        <td className="px-4 py-2.5 font-semibold">
                          {SUPPORT_PRIORITY_LABELS[t.prioridade]}
                        </td>
                        <td className="px-4 py-2.5 whitespace-nowrap">
                          <StatusLabel
                            tone={TICKET_STATUS_TONE[t.status]}
                            label={SUPPORT_STATUS_LABELS[t.status]}
                            showCheck={t.status === 'resolvido'}
                          />
                        </td>
                        <td className="px-4 py-2.5 font-mono-num whitespace-nowrap">
                          {formatDate(t.criadoEm)}
                        </td>
                        <td className="px-4 py-2.5 text-right whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => handleOpenDetailTicket(t)}
                            className="text-xs font-bold text-[#8C6A12] dark:text-[#D4A437] hover:underline cursor-pointer"
                          >
                            Ver / Tratar
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="p-8 text-center text-sm text-[#4B5A73] dark:text-[#B3BFD3] space-y-2">
                <p>Nenhum chamado de suporte registrado até o momento.</p>
                <button
                  type="button"
                  onClick={() => setNewTicketOpen(true)}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#0B1F40] dark:bg-[#D4A437] text-white dark:text-[#1A1305] px-4 py-2 text-xs font-bold cursor-pointer"
                >
                  <MessageSquarePlus className="h-3.5 w-3.5" />
                  Registrar primeiro chamado
                </button>
              </div>
            )}
          </section>
        </div>
      )}

      {/* TAB 3: DIAGNÓSTICO E INTEGRIDADE */}
      {subTab === 'diagnostico' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <KpiCard
              title="Verificações aprovadas"
              value={`${diagnostics.okCount}/${diagnostics.totalChecks}`}
              subtitle={
                diagnostics.attentionCount > 0
                  ? `${diagnostics.attentionCount} item(ns) com alerta`
                  : 'Tudo em conformidade'
              }
              accentColor="#0E7A4F"
            />
            <KpiCard
              title="Empresas monitoradas"
              value={String(diagnostics.counts.activeClients)}
              subtitle={`${diagnostics.counts.clients} cadastrada(s) no total`}
              accentColor="#0B1F40"
            />
            <KpiCard
              title="Base Contábil / Fiscal"
              value={String(diagnostics.counts.journalEntries + diagnostics.counts.fiscalInvoices)}
              subtitle={`${diagnostics.counts.journalEntries} lanç. · ${diagnostics.counts.fiscalInvoices} XML(s)`}
              accentColor="#C9A23A"
            />
            <KpiCard
              title="Tamanho do Backup JSON"
              value={`${diagnostics.counts.estimatedJsonKb} KB`}
              subtitle="Armazenamento local ativo"
              accentColor="#4B5A73"
            />
          </div>

          <section className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] overflow-hidden">
            <div className="px-4 py-3 border-b border-[#E0E4EC] dark:border-[#22314D] flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Activity className="h-4 w-4 text-[#8C6A12] dark:text-[#D4A437]" />
                <h3 className="text-sm font-extrabold">
                  Auditoria Técnica de Integridade do Sistema
                </h3>
              </div>
              <span className="text-xs text-[#4B5A73] dark:text-[#B3BFD3] font-mono-num">
                Atualizado em {formatDate(diagnostics.generatedAt)}
              </span>
            </div>

            <div className="divide-y divide-[#E0E4EC] dark:divide-[#22314D]">
              {diagnostics.checks.map((chk) => (
                <div
                  key={chk.id}
                  className="px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs"
                >
                  <div className="flex items-start gap-2.5 min-w-0 flex-1">
                    <ShieldCheck
                      className={`h-4 w-4 shrink-0 mt-0.5 ${
                        chk.status === 'ok'
                          ? 'text-[#0E7A4F] dark:text-[#4CC38A]'
                          : chk.status === 'critico'
                            ? 'text-[#B03A2E] dark:text-[#F07B6E]'
                            : 'text-[#B86E00] dark:text-[#FBBF24]'
                      }`}
                    />
                    <div>
                      <div className="font-bold text-[#0B1F40] dark:text-[#F1F3F8]">
                        {chk.titulo}
                      </div>
                      <div className="text-[#4B5A73] dark:text-[#B3BFD3] mt-0.5">{chk.detalhe}</div>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <StatusLabel
                      tone={
                        chk.status === 'ok'
                          ? 'success'
                          : chk.status === 'critico'
                            ? 'danger'
                            : 'warning'
                      }
                      label={
                        chk.status === 'ok'
                          ? 'Conforme'
                          : chk.status === 'critico'
                            ? 'Crítico'
                            : 'Atenção'
                      }
                      showCheck={chk.status === 'ok'}
                    />
                    {chk.status !== 'ok' && (
                      <button
                        type="button"
                        onClick={() =>
                          onNavigateModule(
                            chk.id === 'provider-profile' || chk.id === 'google-drive'
                              ? 'configuracoes'
                              : chk.id === 'accounting-balance'
                                ? 'contabil'
                                : 'gestao',
                          )
                        }
                        className="rounded-lg border border-[#E0E4EC] dark:border-[#22314D] px-2.5 py-1 font-bold hover:border-[#8C6A12] cursor-pointer"
                      >
                        Corrigir
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </section>
        </div>
      )}

      {/* Modal: Abrir Novo Chamado */}
      <Modal
        open={newTicketOpen}
        title="Novo Chamado — Fale Conosco"
        onClose={() => setNewTicketOpen(false)}
        maxWidthClass="max-w-lg"
      >
        <form onSubmit={handleCreateTicket} className="space-y-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#D4A437]/30 bg-[#FAFBFD] dark:bg-[#0D1A2E] px-3 py-2">
            <p className="text-[11px] font-semibold text-[#4B5A73] dark:text-[#B3BFD3]">
              Prefere falar sua dúvida ou solicitação? Use o microfone.
            </p>
            <VoiceFormButton
              context={ticketVoiceContext}
              onApplyValues={handleApplyTicketVoice}
              sessionKey="novo-chamado-fale-conosco"
              compact
              onNotify={onNotify}
              exampleHint="Abra um chamado com prioridade alta sobre envio de guias fiscais: precisamos confirmar o vencimento do DAS deste mês."
            />
          </div>

          <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
            Assunto *
            <input
              required
              value={tAssunto}
              onChange={(e) => setTAssunto(e.target.value)}
              placeholder="Ex.: Dúvida no envio automático do Google Drive ou cálculo XML"
              className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal"
            />
          </label>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
              Módulo / Categoria
              <select
                value={tCategoria}
                onChange={(e) => setTCategoria(e.target.value as SupportTicketCategory)}
                className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal"
              >
                {Object.entries(SUPPORT_CATEGORY_LABELS).map(([k, lbl]) => (
                  <option key={k} value={k}>
                    {lbl}
                  </option>
                ))}
              </select>
            </label>

            <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
              Prioridade
              <select
                value={tPrioridade}
                onChange={(e) => setTPrioridade(e.target.value as SupportTicketPriority)}
                className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal"
              >
                {Object.entries(SUPPORT_PRIORITY_LABELS).map(([k, lbl]) => (
                  <option key={k} value={k}>
                    {lbl}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
            Empresa relacionada (opcional)
            <select
              value={tClientId}
              onChange={(e) => setTClientId(e.target.value)}
              className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal"
            >
              <option value="">Geral do escritório (sem empresa específica)</option>
              {state.c.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.nome}
                </option>
              ))}
            </select>
          </label>

          <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
            Descrição detalhada *
            <textarea
              required
              rows={3}
              value={tDescricao}
              onChange={(e) => setTDescricao(e.target.value)}
              placeholder="Descreva o ocorrido, competência, número do documento ou orientação solicitada..."
              className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal"
            />
          </label>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setNewTicketOpen(false)}
              className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] px-4 py-2 text-sm font-bold cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              className="rounded-xl bg-[#0B1F40] dark:bg-[#D4A437] text-white dark:text-[#1A1305] px-4 py-2 text-sm font-bold cursor-pointer"
            >
              Registrar chamado
            </button>
          </div>
        </form>
      </Modal>

      {/* Modal: Detalhe / Tratativa de Chamado */}
      <Modal
        open={Boolean(detailTicket)}
        title={detailTicket ? `Chamado ${detailTicket.protocolo} — ${detailTicket.assunto}` : ''}
        onClose={() => setDetailTicket(null)}
        maxWidthClass="max-w-lg"
      >
        {detailTicket && (
          <form onSubmit={handleSaveTicketTransition} className="space-y-3.5 text-xs">
            <div className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F8FAFD] dark:bg-[#0D192D] p-3.5 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-bold text-[#0B1F40] dark:text-[#F1F3F8]">
                  {SUPPORT_CATEGORY_LABELS[detailTicket.categoria]} · Prioridade{' '}
                  {SUPPORT_PRIORITY_LABELS[detailTicket.prioridade]}
                </span>
                <span className="font-mono-num text-[#4B5A73] dark:text-[#B3BFD3]">
                  Aberto em {formatDate(detailTicket.criadoEm)}
                </span>
              </div>
              <p className="text-sm text-[#0B1F40] dark:text-[#F1F3F8]">{detailTicket.descricao}</p>
            </div>

            <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
              Atualizar situação
              <select
                value={procStatus}
                onChange={(e) => setProcStatus(e.target.value as SupportTicketStatus)}
                className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal"
              >
                <option value="aberto">Aberto</option>
                <option value="em_atendimento">Em atendimento</option>
                <option value="resolvido">Resolvido</option>
              </select>
            </label>

            <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
              Registro de solução / resposta técnica
              <textarea
                rows={3}
                value={procReply}
                onChange={(e) => setProcReply(e.target.value)}
                placeholder="Anote a solução aplicada ou orientação ao solicitante..."
                className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal"
              />
            </label>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setDetailTicket(null)}
                className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] px-4 py-2 text-sm font-bold cursor-pointer"
              >
                Fechar
              </button>
              <button
                type="submit"
                className="rounded-xl bg-[#0B1F40] dark:bg-[#D4A437] text-white dark:text-[#1A1305] px-4 py-2 text-sm font-bold cursor-pointer"
              >
                Salvar atendimento
              </button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
}
