export type CrmApexSubView =
  | 'painel'
  | 'monitoramento_whatsapp'
  | 'performance_whatsapp'
  | 'performance_ia'
  | 'historico_ia'
  | 'conversas'
  | 'kanban'
  | 'fluxos'
  | 'disparos_agendados'
  | 'contatos'
  | 'importacao_sync'
  | 'auto_responder'
  | 'instrucoes_ia'
  | 'agentes_ia'
  | 'whatsapp'
  | 'configuracoes_crm';

export type CrmBusinessNicheId =
  | 'contabilidade'
  | 'saude_estetica'
  | 'beleza_estetica'
  | 'imobiliaria'
  | 'advocacia'
  | 'ecommerce_varejo'
  | 'educacao'
  | 'automotivo'
  | 'servicos_agencia'
  | 'arte_design'
  | 'cartonagem_papelaria'
  | 'sublimacao_brindes'
  | 'turismo_viagens'
  | 'alimentacao_gastronomia'
  | 'agronegocio'
  | 'personalizado';

export interface CrmBusinessProfile {
  nicheId: CrmBusinessNicheId;
  subniche?: string;
  businessName: string;
  segmentLabel: string;
  offerSummary: string;
  workingHours: string;
  updatedAtIso: string;
}

export type CrmFlowTriggerType = 'qualquer_mensagem' | 'palavras_chave' | 'fora_horario';

export type CrmFlowStepType =
  | 'mensagem'
  | 'menu_opcoes'
  | 'coleta_dados'
  | 'condicao'
  | 'midia'
  | 'temporizador'
  | 'resposta_ia'
  | 'acao_crm'
  | 'transferir_humano';

export type CrmFlowSalesStage =
  | 'acolhimento'
  | 'qualificacao'
  | 'oferta'
  | 'objecoes'
  | 'negociacao'
  | 'fechamento'
  | 'recuperacao';

export type CrmFlowMediaType =
  | 'imagem'
  | 'video'
  | 'audio'
  | 'documento'
  | 'pdf'
  | 'catalogo'
  | 'link';

export type CrmFlowConditionOperator =
  | 'contem'
  | 'igual'
  | 'existe'
  | 'nao_contem'
  | 'preenchido'
  | 'maior_que';

export interface CrmFlowHumanizationConfig {
  personalityName: string;
  toneStyle: 'acolhedor' | 'consultivo' | 'objetivo' | 'persuasivo' | 'sofisticado';
  languageStyle: 'formal' | 'equilibrada' | 'descontraida';
  emojiLevel: 'nenhum' | 'moderado' | 'expressivo';
  messageLength: 'curta' | 'media' | 'detalhada';
  salesApproach: 'consultiva' | 'direta' | 'educativa' | 'recuperacao';
  handoffRules: string;
  handoffKeywords: string[];
}

export interface CrmFlowTimingConfig {
  replyDelaySeconds: number;
  betweenMessagesSeconds: number;
  waitForLeadMinutes: number;
  humanEscalationMinutes: number;
  businessHoursStart: string;
  businessHoursEnd: string;
  businessDays: string[];
  afterHoursBehavior?: 'atender_e_agendar' | 'coletar_e_avisar' | 'pausar';
  aiSuggestedNote?: string;
}

export interface CrmFlowKnowledgeItem {
  id: string;
  category: 'produto' | 'servico' | 'preco' | 'prazo' | 'condicao' | 'catalogo' | 'faq';
  title: string;
  details: string;
  priceText?: string;
  turnaroundText?: string;
  linkUrl?: string;
  active: boolean;
}

export type CrmFlowFollowUpTrigger =
  | 'sem_resposta'
  | 'orcamento_pendente'
  | 'abandono_compra';

export interface CrmFlowFollowUpRule {
  id: string;
  enabled: boolean;
  trigger: CrmFlowFollowUpTrigger;
  delayMinutes: number;
  maxAttempts: number;
  message: string;
}

export interface CrmFlowMultimediaPolicy {
  acceptImages: boolean;
  acceptAudio: boolean;
  acceptPdfDocs: boolean;
  acceptVideo: boolean;
  autoTranscribeAudio: boolean;
  autoAnalyzeImages: boolean;
  allowSendCatalogsAndLinks?: boolean;
}

export type CrmFlowRoutingMode =
  | 'sem_direcionamento'
  | 'por_setor'
  | 'multi_whatsapp';

export interface CrmFlowSectorRoute {
  id: string;
  sectorName: string;
  keywords: string[];
  /** Optional: if omitted/empty, routes to this sector inside the same WhatsApp without forcing a 2nd number */
  targetWhatsappLineId?: string;
  attendantName?: string;
  greetingMessage?: string;
  active: boolean;
}

export interface CrmFlowMenuOption {
  id: string;
  key: string;
  label: string;
  keywords: string[];
  replyText?: string;
  nextStepId?: string;
  targetStageId?: string;
  dealTitlePrefix?: string;
  handoffToHuman?: boolean;
  targetSectorId?: string;
  targetWhatsappLineId?: string;
}

export interface CrmFlowStep {
  id: string;
  type: CrmFlowStepType;
  title: string;
  salesStage?: CrmFlowSalesStage;
  message?: string;
  options?: CrmFlowMenuOption[];
  collectFieldKey?: string;
  collectFieldLabel?: string;
  conditionField?: string;
  conditionOperator?: CrmFlowConditionOperator;
  conditionValue?: string;
  trueNextStepId?: string;
  falseNextStepId?: string;
  mediaType?: CrmFlowMediaType;
  mediaTitle?: string;
  mediaFileName?: string;
  mediaUrl?: string;
  mediaCaption?: string;
  acceptLeadMedia?: boolean;
  delaySeconds?: number;
  waitTimeoutMinutes?: number;
  timeoutNextStepId?: string;
  aiPromptGuidance?: string;
  targetStageId?: string;
  dealPriority?: CrmDealPriority;
  serviceTag?: string;
  handoffDepartment?: string;
  handoffSectorId?: string;
  handoffWhatsappLineId?: string;
  handoffWhatsappNumber?: string;
  handoffSendDirectLink?: boolean;
  handoffNotifyAttendant?: boolean;
  nextStepId?: string;
}

export interface CrmAttendanceContextIds {
  empresa_id: string;
  nicho_id: CrmBusinessNicheId;
  fluxo_id: string;
  campanha_id: string;
  lote_id: string;
  contato_id: string;
  contextKey: string;
  empresaNome?: string;
  nichoLabel?: string;
  fluxoNome?: string;
  campanhaTitulo?: string;
  loteCodigo?: string;
}

export interface CrmIsolatedMemoryEntry {
  id: string;
  sender: 'cliente' | 'ia' | 'humano';
  senderName: string;
  body: string;
  createdAtIso: string;
}

export interface CrmIsolatedAttendanceThread {
  contextKey: string;
  empresa_id: string;
  nicho_id: CrmBusinessNicheId;
  fluxo_id: string;
  campanha_id: string;
  lote_id: string;
  contato_id: string;
  contactPhoneKey: string;
  empresaNome?: string;
  nichoLabel?: string;
  fluxoNome?: string;
  campanhaTitulo?: string;
  loteCodigo?: string;
  status: 'ativo' | 'encerrado';
  messages: CrmIsolatedMemoryEntry[];
  createdAtIso: string;
  updatedAtIso: string;
}

export interface CrmLeadFlow {
  id: string;
  name: string;
  empresa_id?: string;
  empresaNome?: string;
  companyOfferSummary?: string;
  companyRestrictions?: string;
  nicheId: CrmBusinessNicheId;
  subniche?: string;
  description: string;
  enabled: boolean;
  triggerType: CrmFlowTriggerType;
  triggerKeywords: string[];
  matchMode: CrmAutoResponderMatchMode;
  agentId: string;
  autoCreateDeal: boolean;
  initialStageId: string;
  steps: CrmFlowStep[];
  executionCount: number;
  qualifiedCount: number;
  salesCount?: number;
  abandonedCount?: number;
  publishStatus?: 'rascunho' | 'publicado';
  publishedVersion?: number;
  publishedAtIso?: string;
  hasUnpublishedChanges?: boolean;
  lastAutoSavedAtIso?: string;
  humanization?: CrmFlowHumanizationConfig;
  timing?: CrmFlowTimingConfig;
  knowledgeItems?: CrmFlowKnowledgeItem[];
  strictKnowledgeOnly?: boolean;
  followUps?: CrmFlowFollowUpRule[];
  multimediaPolicy?: CrmFlowMultimediaPolicy;
  entryWhatsappLineId?: string;
  defaultHandoffWhatsappLineId?: string;
  /** Optional routing mode: no forced sequence by default, optional sector routing, or optional 2-WhatsApp handoff */
  routingMode?: CrmFlowRoutingMode;
  sectorRoutes?: CrmFlowSectorRoute[];
  lastTriggeredAtIso?: string;
  updatedAtIso: string;
}

export interface CrmFlowSessionState {
  flowId: string;
  currentStepId: string;
  waitingFor: 'menu' | 'input' | 'condition' | null;
  collectedData: Record<string, string>;
  startedAtIso: string;
  updatedAtIso: string;
  empresa_id?: string;
  nicho_id?: CrmBusinessNicheId;
  fluxo_id?: string;
  campanha_id?: string;
  lote_id?: string;
  contato_id?: string;
  contextKey?: string;
}

export interface CrmFlowExecutionLog {
  id: string;
  flowId: string;
  flowName: string;
  stepTitle: string;
  contactId?: string;
  contactName: string;
  contactPhone: string;
  incomingText: string;
  replyText: string;
  crmActions: string[];
  deliveredWhatsapp: boolean;
  createdAtIso: string;
  empresa_id?: string;
  empresaNome?: string;
  nicho_id?: CrmBusinessNicheId;
  campanha_id?: string;
  lote_id?: string;
  contextKey?: string;
}

export type CrmConversationStatus = 'aberta' | 'finalizada';

export type CrmMessageSender = 'cliente' | 'humano' | 'ia' | 'nota';

export type CrmContactSource =
  | 'manual'
  | 'whatsapp'
  | 'google'
  | 'csv'
  | 'vcard'
  | 'sistema';

export type CrmMessageButtonAction =
  | 'entrar_grupo'
  | 'continuar'
  | 'sair'
  | 'falar_atendente'
  | 'abrir_link'
  | 'custom';

export interface CrmMessageButton {
  id: string;
  label: string;
  action: CrmMessageButtonAction;
  url?: string;
  replyText?: string;
  style?: 'primary' | 'secondary' | 'danger';
}

export interface CrmMessage {
  id: string;
  conversationId: string;
  sender: CrmMessageSender;
  senderName: string;
  body: string;
  createdAtIso: string;
  whatsappDelivered?: boolean;
  whatsappError?: string;
  buttons?: CrmMessageButton[];
  isFirstContactTemplate?: boolean;
  clickedButtonId?: string;
  attendanceContext?: Partial<CrmAttendanceContextIds>;
  whatsappAccountId?: string;
  whatsappAccountLabel?: string;
}

export interface CrmContact {
  id: string;
  name: string;
  company: string;
  phone: string;
  email: string;
  avatarInitials: string;
  avatarTone: string;
  notes: string;
  createdAtIso: string;
  source?: CrmContactSource;
  whatsappJid?: string;
  googleResourceName?: string;
  optedOut?: boolean;
  optedOutAtIso?: string;
}

export interface CrmConversation {
  id: string;
  contactId: string;
  status: CrmConversationStatus;
  unreadCount: number;
  lastMessageAtIso: string;
  messages: CrmMessage[];
  activeAttendanceContext?: Partial<CrmAttendanceContextIds>;
  whatsappAccountId?: string;
  assignedSector?: string;
}

export type CrmAiToneOfVoice =
  | 'consultivo_executivo'
  | 'cordial_proximo'
  | 'tecnico_tributario'
  | 'comercial_objetivo'
  | 'personalizado';

export interface CrmAiKnowledgeDocument {
  id: string;
  title: string;
  category:
    | 'Planos & Preços'
    | 'Processos & SLA'
    | 'FAQ & Objeções'
    | 'Política Comercial'
    | 'Manual Técnico';
  fileName?: string;
  content: string;
  enabled: boolean;
  updatedAtIso: string;
}

export interface CrmAiAgent {
  id: string;
  name: string;
  specialty: string;
  model: string;
  active: boolean;
  autoQualify: boolean;
  handoffToHuman: boolean;
  autoReplyInChat?: boolean;
  responseDelaySeconds?: number;
  temperature?: number;
  maxOutputTokens?: number;
  toneOfVoice?: CrmAiToneOfVoice;
  toneInstructions?: string;
  systemPrompt: string;
  knowledgeBase: string;
  knowledgeDocuments?: CrmAiKnowledgeDocument[];
  conversationsToday?: number;
  tokensUsedToday?: number;
}

export interface CrmAiSystemInstructions {
  enabled: boolean;
  applyToAutoResponder: boolean;
  companyName: string;
  companySegment: string;
  businessHours: string;
  companyContext: string;
  toneOfVoice: CrmAiToneOfVoice;
  toneInstructions: string;
  systemDirectives: string;
  restrictions: string;
  updatedAtIso: string;
}

export type CrmAutoResponderMatchMode = 'any' | 'all' | 'exact';

export type CrmAutoResponderResponseMode = 'ai_persona' | 'fixed_template';

export interface CrmAutoResponderRule {
  id: string;
  name: string;
  enabled: boolean;
  keywords: string[];
  matchMode: CrmAutoResponderMatchMode;
  responseMode: CrmAutoResponderResponseMode;
  agentId: string;
  aiGuidance: string;
  fixedReply?: string;
  cooldownMinutes: number;
  triggerCount: number;
  lastTriggeredAtIso?: string;
  updatedAtIso: string;
}

export type CrmWeekdayKey = 'seg' | 'ter' | 'qua' | 'qui' | 'sex' | 'sab' | 'dom';

export interface CrmBusinessDaySchedule {
  day: CrmWeekdayKey;
  enabled: boolean;
  start: string; // HH:mm
  end: string; // HH:mm
  lunchBreakEnabled?: boolean;
  lunchStart?: string; // HH:mm
  lunchEnd?: string; // HH:mm
}

export interface CrmAutoResponderScheduleConfig {
  /** Delay before sending an automatic reply (typing simulation / humanization) */
  minReplyDelaySeconds: number;
  /** Minimum wait interval between consecutive automated replies to the same contact */
  betweenMessagesSeconds: number;
  /** Optional jitter percentage (0-40) to humanize intervals */
  randomizeDelayPct: number;
  /** When true, the bot only replies during the configured business hours */
  businessHoursOnly: boolean;
  timezone: string;
  outOfHoursAction: 'silenciar' | 'enviar_aviso_unico';
  outOfHoursMessage: string;
  schedule: CrmBusinessDaySchedule[];
  updatedAtIso: string;
}

export interface CrmAutoResponderLog {
  id: string;
  ruleId: string;
  ruleName: string;
  contactId?: string;
  contactName: string;
  contactPhone: string;
  matchedKeywords: string[];
  incomingExcerpt: string;
  replyExcerpt: string;
  fullIncomingBody?: string;
  fullReplyBody?: string;
  agentName: string;
  deliveredWhatsapp: boolean;
  errorMessage?: string;
  createdAtIso: string;
}

export type CrmDealPriority = 'alta' | 'media' | 'baixa';

export interface CrmPipelineStage {
  id: string;
  name: string;
  color: string;
  position: number;
  probability?: number;
  description?: string;
  isWon?: boolean;
  isLost?: boolean;
}

export interface CrmDeal {
  id: string;
  contactId: string;
  conversationId?: string;
  stageId: string;
  title: string;
  value: number;
  ownerName: string;
  priority?: CrmDealPriority;
  probability?: number;
  serviceTag?: string;
  expectedCloseDateIso?: string;
  nextAction?: string;
  nextActionDateIso?: string;
  lostReason?: string;
  notes?: string;
  createdAtIso?: string;
  closedAtIso?: string;
  updatedAtIso: string;
}

export type CrmBroadcastRecurrence = 'unico' | 'diario' | 'semanal' | 'mensal';

export type CrmBroadcastAudienceType =
  | 'lista_importada'
  | 'nunca_enviei'
  | 'contatos_selecionados'
  | 'etapa_kanban'
  | 'origem_contato'
  | 'clientes_erp'
  | 'todos_contatos';

export type CrmBroadcastStatus =
  | 'agendado'
  | 'enviando'
  | 'concluido'
  | 'parcial'
  | 'falha'
  | 'pausado'
  | 'cancelado';

export interface CrmContactDispatchRecord {
  phoneKey: string;
  contactId?: string;
  contactName: string;
  contactPhone: string;
  dispatchCount: number;
  lastDispatchedAtIso: string;
  lastCampaignId: string;
  lastCampaignTitle: string;
  lastStatus: 'enviado' | 'falha';
}

export interface CrmBroadcastRecipientResult {
  contactId?: string;
  contactName: string;
  contactPhone: string;
  status: 'enviado' | 'falha';
  renderedBody: string;
  errorMessage?: string;
  sentAtIso: string;
}

export type CrmBroadcastDispatchMode = 'imediato' | 'agendado';

export interface CrmScheduledBroadcast {
  id: string;
  dispatchMode?: CrmBroadcastDispatchMode;
  title: string;
  empresa_id?: string;
  empresaNome?: string;
  nicho_id?: CrmBusinessNicheId;
  nichoLabel?: string;
  fluxo_id?: string;
  fluxoNome?: string;
  messageTemplate: string;
  audienceType: CrmBroadcastAudienceType;
  targetContactIds: string[];
  targetStageId?: string;
  targetSource?: CrmContactSource;
  importedSourceFilter?: 'todos_importados' | CrmContactSource;
  allowResendToDispatched?: boolean;
  buttons?: CrmMessageButton[];
  onlyFirstContact?: boolean;
  scheduledForIso: string;
  recurrence: CrmBroadcastRecurrence;
  intervalSeconds: number;
  status: CrmBroadcastStatus;
  createdBy: string;
  createdAtIso: string;
  updatedAtIso: string;
  lastRunAtIso?: string;
  totalRecipients: number;
  sentCount: number;
  failedCount: number;
  results: CrmBroadcastRecipientResult[];
}

export type CrmDispatchLotStatus =
  | 'aguardando'
  | 'em_execucao'
  | 'pausado'
  | 'concluido'
  | 'parcial'
  | 'falha'
  | 'encerrado';

export type CrmDispatchLotRecipientStatus =
  | 'pendente'
  | 'enviado'
  | 'respondido'
  | 'falha'
  | 'cancelado';

export interface CrmDispatchLotRecipient {
  contato_id: string;
  contactName: string;
  contactPhone: string;
  phoneDigits: string;
  phoneKey: string;
  whatsappJid?: string;
  company?: string;
  status: CrmDispatchLotRecipientStatus;
  renderedBody: string;
  sentAtIso?: string;
  repliedAtIso?: string;
  replyExcerpt?: string;
  errorMessage?: string;
  contextKey: string;
}

export interface CrmDispatchLotHistoryEvent {
  id: string;
  timestampIso: string;
  action:
    | 'lote_criado'
    | 'execucao_iniciada'
    | 'lote_pausado'
    | 'lote_retomado'
    | 'lote_encerrado'
    | 'lote_concluido'
    | 'contato_respondido'
    | 'falha_envio';
  detail: string;
}

export interface CrmDispatchLot {
  id: string;
  codigo: string;
  campanha_id: string;
  campanhaTitulo: string;
  empresa_id: string;
  empresaNome: string;
  nicho_id: CrmBusinessNicheId;
  nichoLabel: string;
  fluxo_id: string;
  fluxoNome: string;
  dispatchMode: CrmBroadcastDispatchMode;
  isPreviewRun?: boolean;
  status: CrmDispatchLotStatus;
  createdAtIso: string;
  startedAtIso?: string;
  pausedAtIso?: string;
  resumedAtIso?: string;
  endedAtIso?: string;
  updatedAtIso: string;
  createdBy: string;
  intervalSeconds: number;
  messageTemplate: string;
  buttons?: CrmMessageButton[];
  totalContacts: number;
  sentCount: number;
  pendingCount: number;
  repliedCount: number;
  failedCount: number;
  recipients: CrmDispatchLotRecipient[];
  history: CrmDispatchLotHistoryEvent[];
}

export type WhatsappConnectionStatus =
  | 'disconnected'
  | 'connecting'
  | 'qr_ready'
  | 'connected'
  | 'error';

export type WhatsappConnectionMode = 'baileys' | 'evolution';

export interface CrmWhatsappConnection {
  mode: WhatsappConnectionMode;
  status: WhatsappConnectionStatus;
  profileName: string;
  phoneNumber: string;
  evolutionBaseUrl?: string;
  evolutionInstance?: string;
  connectedAtIso?: string;
}

export type CrmWhatsappLineRole =
  | 'triagem_automatica'
  | 'atendimento_humano'
  | 'misto';

export type CrmWhatsappLineCategory = 'atendimento' | 'suporte_financeiro';

export type CrmWhatsappLineConnectionStatus =
  | 'connected'
  | 'connecting'
  | 'disconnected';

export type CrmAttendantPresence = 'disponivel' | 'ocupado' | 'ausente';

export type CrmOverflowFlowStatus =
  | 'aguardando_humano'
  | 'em_triagem'
  | 'duvida_financeira'
  | 'fora_horario'
  | 'sem_resposta_atendente'
  | 'fluxo_finalizado';

export type CrmWhatsappMonitorVisualStatus =
  | 'online'
  | 'offline'
  | 'aguardando_transbordo';

export interface CrmWhatsappLine {
  id: string;
  label: string;
  phoneNumber: string;
  role: CrmWhatsappLineRole;
  category?: CrmWhatsappLineCategory;
  department?: string;
  attendantName?: string;
  attendantStatus?: CrmAttendantPresence;
  connectionStatus?: CrmWhatsappLineConnectionStatus;
  monitorStatusOverride?: CrmWhatsappMonitorVisualStatus;
  maxConcurrentChats?: number;
  lastHeartbeatIso?: string;
  active: boolean;
  isPrimary?: boolean;
  mode?: WhatsappConnectionMode;
  profileName?: string;
  connectedAtIso?: string;
  evolutionBaseUrl?: string;
  evolutionInstance?: string;
  notes?: string;
}

export type CrmOverflowTriggerMode =
  | 'status_fluxo'
  | 'palavras_chave'
  | 'intencao_ia'
  | 'hibrido';

export type CrmOverflowAiIntent =
  | 'falar_com_humano'
  | 'orcamento_vendas'
  | 'cobranca_boleto'
  | 'suporte_tecnico'
  | 'duvida_fiscal'
  | 'cancelamento_reclamacao'
  | 'agendamento_reuniao';

export interface CrmWhatsappOverflowRule {
  id: string;
  name: string;
  enabled: boolean;
  triggerMode?: CrmOverflowTriggerMode;
  flowStatus: CrmOverflowFlowStatus;
  aiIntent?: CrmOverflowAiIntent;
  minAiConfidence?: number;
  triggerKeywords?: string[];
  targetCategory: CrmWhatsappLineCategory;
  targetLineId?: string;
  fallbackLineId?: string;
  autoOverflowWhenBusy: boolean;
  maxWaitMinutes?: number;
  priority: number;
  updatedAtIso: string;
}

export type CrmOverflowAssignmentStatus =
  | 'aguardando'
  | 'em_atendimento'
  | 'resolvida';

export interface CrmOverflowAssignment {
  id: string;
  conversationId?: string;
  contactId?: string;
  contactName: string;
  contactPhone: string;
  sourceLineId?: string;
  targetLineId: string;
  targetCategory: CrmWhatsappLineCategory;
  attendantName: string;
  flowId?: string;
  flowName: string;
  flowStatus: CrmOverflowFlowStatus;
  detectedIntent?: CrmOverflowAiIntent;
  matchedBy?: CrmOverflowTriggerMode;
  ruleId?: string;
  ruleName?: string;
  status: CrmOverflowAssignmentStatus;
  firstResponseSeconds?: number;
  resolvedAtIso?: string;
  summary?: string;
  transferredAtIso: string;
  updatedAtIso: string;
}

export type CrmSectorRoutingStrategy =
  | 'manter_mesmo_whatsapp'
  | 'distribuicao_equilibrada'
  | 'numero_principal';

export interface CrmSectorRoutingRule {
  id: string;
  sectorName: string;
  description?: string;
  keywords: string[];
  matchMode: CrmAutoResponderMatchMode;
  whatsappLineIds: string[];
  routingStrategy: CrmSectorRoutingStrategy;
  routingDirective: string;
  priority: number;
  onlyBusinessHours?: boolean;
  autoAssignNewAttendances: boolean;
  isFallback?: boolean;
  active: boolean;
  createdAtIso: string;
  updatedAtIso: string;
}

export type CrmAppointmentType =
  | 'atendimento'
  | 'reuniao'
  | 'retorno'
  | 'demonstracao'
  | 'entrega_documentos';

export type CrmAppointmentStatus =
  | 'agendado'
  | 'confirmado'
  | 'concluido'
  | 'cancelado';

export interface CrmAppointment {
  id: string;
  title: string;
  description?: string;
  type: CrmAppointmentType;
  status: CrmAppointmentStatus;
  dateIso: string; // YYYY-MM-DD
  startTime: string; // HH:mm
  durationMinutes: number;
  contactId?: string;
  contactName: string;
  contactPhone?: string;
  conversationId?: string;
  dealId?: string;
  sector?: string;
  assignedTo: string;
  source: 'manual' | 'conversa' | 'fluxo';
  sourceExcerpt?: string;
  syncWithSystemCalendar: boolean;
  reminderMinutesBefore?: number;
  createdAtIso: string;
  updatedAtIso: string;
}

export interface CrmApexState {
  connection: CrmWhatsappConnection;
  whatsappLines?: CrmWhatsappLine[];
  sectorRoutingRules?: CrmSectorRoutingRule[];
  appointments?: CrmAppointment[];
  overflowRules?: CrmWhatsappOverflowRule[];
  overflowAssignments?: CrmOverflowAssignment[];
  businessProfile?: CrmBusinessProfile;
  contacts: CrmContact[];
  conversations: CrmConversation[];
  aiAgents: CrmAiAgent[];
  aiSystemInstructions?: CrmAiSystemInstructions;
  autoResponderEnabled?: boolean;
  autoResponderSchedule?: CrmAutoResponderScheduleConfig;
  autoResponderRules?: CrmAutoResponderRule[];
  autoResponderLogs?: CrmAutoResponderLog[];
  flows?: CrmLeadFlow[];
  flowSessions?: Record<string, CrmFlowSessionState>;
  flowLogs?: CrmFlowExecutionLog[];
  scheduledBroadcasts?: CrmScheduledBroadcast[];
  dispatchLots?: CrmDispatchLot[];
  isolatedAttendanceMemory?: Record<string, CrmIsolatedAttendanceThread>;
  dispatchedRegistry?: Record<string, CrmContactDispatchRecord>;
  stages: CrmPipelineStage[];
  deals: CrmDeal[];
}
