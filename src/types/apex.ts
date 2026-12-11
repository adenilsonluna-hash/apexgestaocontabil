import type { CrmApexState } from './crmApex.js';

export type UserRole =
  | 'comum'
  | 'basico'
  | 'funcionario'
  | 'rh'
  | 'financeiro'
  | 'contador'
  | 'admin'
  | 'auditor';

export type UserDocType = 'cpf' | 'cnpj' | 'outro';

export type ThemeMode = 'auto' | 'light' | 'dark';

export type SloganCaseMode = 'normal' | 'uppercase' | 'lowercase' | 'capitalize';
export type LogoResolutionMode = 'padrao' | 'hd' | 'ultra';
export type LogoRadiusMode = 'quadrado' | 'arredondado' | 'circular';
export type BrandLetterSpacingMode = 'compacto' | 'normal' | 'amplo';

export interface BrandSettings {
  logoUrl?: string;
  title?: string;
  slogan?: string;
  sloganCase?: SloganCaseMode;
  logoScale?: number;
  logoFit?: 'contain' | 'cover';
  logoBg?: 'dark_emblem' | 'auto' | 'light' | 'transparent';
  removeWhiteBg?: boolean;
  whiteThreshold?: number;
  trimEmptySpace?: boolean;
  adaptDarkInk?: boolean;
  logoResolution?: LogoResolutionMode;
  logoRadius?: LogoRadiusMode;
  logoBoxSize?: number;
  titleFontSize?: number;
  sloganFontSize?: number;
  letterSpacing?: BrandLetterSpacingMode;
  logoSharpen?: boolean;
}

export type SystemModuleKey =
  | 'painel'
  | 'crm'
  | 'clientes'
  | 'fornecedores'
  | 'area'
  | 'apoio'
  | 'inteligencia'
  | 'agenda'
  | 'financeiro'
  | 'relatorios'
  | 'pessoal'
  | 'contabil'
  | 'fiscal'
  | 'auditoria'
  | 'configuracoes';

export interface StaffPermissions {
  consultar: boolean;
  editar: boolean;
  baixar: boolean;
  excluir: boolean;
  gerenciarClientes: boolean;
  escrituracaoFiscal: boolean;
  gerenciarContratos: boolean;
  gerenciarDocumentos: boolean;
  gerenciarRh: boolean;
  gerenciarPortal: boolean;
  verRelatorios: boolean;
  verAuditoria: boolean;
  assinarDocumentos: boolean;
  gerenciarUsuarios: boolean;
  configurarSistema: boolean;
}

export interface PortalPermissions {
  parc: boolean;
  rec: boolean;
  doc: boolean;
  gui: boolean;
  up: boolean;
  rh: boolean;
  emitRec?: boolean;
  emitOrc?: boolean;
  entradaSaida?: boolean;
  contasPagar?: boolean;
  contasReceber?: boolean;
  fornecedores?: boolean;
  clientes?: boolean;
  radar?: boolean;
  assinaturaManualUsuarios?: boolean;
}

export type PixKeyType = 'celular' | 'cpf' | 'cnpj' | 'email' | 'aleatoria';

export type BusinessNicheId =
  | 'contabilidade'
  | 'comercio'
  | 'saude'
  | 'tecnologia'
  | 'construcao'
  | 'alimentacao'
  | 'transporte'
  | 'educacao'
  | 'agronegocio'
  | 'servicos_gerais';

export type ClientRadarCurationMode = 'nicho' | 'manual';

export interface RadarNicheDefinition {
  id: string;
  label: string;
  keywords?: string[];
  color?: string;
}

export interface RadarConsumptionEvent {
  id: string;
  clientId: string;
  clientName?: string;
  url: string;
  title: string;
  niches: string[];
  mediaType: 'artigo' | 'video';
  consumedAtIso: string;
  modelo?: boolean;
}

export interface ClientRadarCuratedItem {
  url: string;
  title: string;
  summary: string;
  sourceName: string;
  primaryCategory: string;
  mediaType: 'artigo' | 'video';
  publishedAtIso: string;
  thumbnailUrl?: string | null;
  youtubeVideoId?: string | null;
  duration?: string | null;
  niches?: string[];
}

export interface ClientRadarConfig {
  enabled: boolean;
  curationMode?: ClientRadarCurationMode;
  preferredNiches?: string[];
  excludedUrls?: string[];
  selectedUrls: string[];
  selectedItems?: ClientRadarCuratedItem[];
  updatedAt?: string;
  updatedBy?: string;
}

export interface ClientDriveFolderConfig {
  folderId: string;
  folderName: string;
  folderUrl?: string;
  autoSync?: boolean;
  linkedAt?: string;
}

export type TaxRegime =
  | 'simples_nacional'
  | 'lucro_presumido'
  | 'lucro_real'
  | 'mei';

export interface StructuredAddress {
  cep: string;
  logradouro: string;
  numero: string;
  complemento?: string;
  bairro: string;
  cidade: string;
  uf: string;
}

export type ClientStatus = 'ativo' | 'inativo' | 'em_implantacao';

export type ClientModuleKey =
  | 'painel'
  | 'cadastro'
  | 'documentos'
  | 'financeiro'
  | 'entradas_saidas'
  | 'contas_pagar'
  | 'contas_receber'
  | 'fornecedores'
  | 'clientes'
  | 'contabilidade'
  | 'fiscal'
  | 'pessoal'
  | 'balancos'
  | 'obrigacoes'
  | 'relatorios'
  | 'emissoes';

export type ClientActionKey =
  | 'visualizar'
  | 'cadastrar'
  | 'editar'
  | 'excluir'
  | 'enviarDocumentos'
  | 'baixarDocumentos'
  | 'aprovarInformacoes'
  | 'consultarRelatorios';

export interface ClientGranularPermissions {
  modules: Record<ClientModuleKey, boolean>;
  actions: Record<ClientActionKey, boolean>;
  moduleActions?: Partial<Record<ClientModuleKey, Partial<Record<ClientActionKey, boolean>>>>;
  updatedAt?: string;
  updatedBy?: string;
}

export type InformationVisibility = 'interno' | 'aguardando_aprovacao' | 'compartilhado';

export type ReviewConferenceStatus = 'pendente_conferencia' | 'conferido' | 'aprovado';

export type BalanceStatus = 'pendente' | 'em_elaboracao' | 'concluido' | 'entregue';

export interface CompanyBalanceRecord {
  id: string;
  clientId: string;
  exercicio: string;
  status: BalanceStatus;
  responsavel?: string;
  visibilidade: InformationVisibility;
  conferencia: ReviewConferenceStatus;
  observacaoInterna?: string;
  observacaoCompartilhada?: string;
  atualizadoPor?: string;
  atualizadoEm?: string;
  entregueEm?: string;
}

export type CompanyChecklistArea =
  | 'cadastro'
  | 'documentos'
  | 'contabilidade'
  | 'fiscal'
  | 'tributario'
  | 'pessoal';

export type CompanyChecklistStatus =
  | 'pendente'
  | 'em_andamento'
  | 'aguardando_cliente'
  | 'concluido'
  | 'atrasado';

export interface CompanyChecklistItem {
  id: string;
  clientId: string;
  area: CompanyChecklistArea;
  descricao: string;
  competencia: string;
  prazo?: string;
  responsavel: string;
  status: CompanyChecklistStatus;
  regimeAplicavel?: TaxRegime;
  origem: 'automatico' | 'escritorio' | 'cliente';
  visibilidade: InformationVisibility;
  conferencia: ReviewConferenceStatus;
  cadastradoPor?: string;
  atualizadoPor?: string;
  atualizadoEm?: string;
  observacao?: string;
}

export interface ClientPartnerSummary {
  nome: string;
  cpf?: string;
  qualificacao?: string;
  participacaoPct?: number;
}

export interface Client {
  id: string;
  codigo?: string;
  nome: string;
  doc?: string;
  tel?: string;
  email?: string;
  end?: string;
  enderecoDetalhado?: StructuredAddress;
  obs?: string;
  regime?: TaxRegime;
  cnae?: string;
  st?: ClientStatus;
  responsavelContabil?: string;
  naturezaJuridica?: string;
  porte?: CompanySize;
  atividadeEconomica?: CompanyActivitySector;
  inscricaoEstadual?: string;
  inscricaoMunicipal?: string;
  enquadramentoContabil?: AccountingStandardCode;
  regimeReconhecimento?: RecognitionBasis;
  periodicidadeApuracao?: TaxFilingPeriodicity;
  usaEstoque?: boolean;
  possuiFolha?: boolean;
  dataAbertura?: string;
  capitalSocial?: number;
  socios?: ClientPartnerSummary[];
  origemCadastro?: 'escritorio' | 'cliente';
  cadastradoPor?: string;
  atualizadoPor?: string;
  atualizadoEm?: string;
  conferenciaCadastro?: ReviewConferenceStatus;
  brand?: BrandSettings;
  assinaturaManualUrl?: string;
  assinaturaManualNome?: string;
  driveFolder?: ClientDriveFolderConfig;
  pixTipo?: string;
  pixChave?: string;
  pixNome?: string;
  pixChaves?: Partial<Record<PixKeyType, string>>;
  meiosPagamento?: string[];
  radarConfig?: ClientRadarConfig;
  pt?: {
    on: boolean;
    p: PortalPermissions;
    token?: string;
    granular?: ClientGranularPermissions;
  };
  tutorialAccess?: ClientTutorialAccessConfig;
  isSelfOffice?: boolean;
  modelo?: boolean;
}

export type EntryType = 'r' | 'p';

export interface PartialSettlement {
  id: string;
  data: string;
  valor: number;
  forma: string;
  robs?: string;
  rnum?: string;
  rdoc?: string;
  baixadoPor?: string;
  baixadoEmIso?: string;
}

export interface ReceiptPayerOverride {
  nome: string;
  doc?: string;
  tel?: string;
  email?: string;
  end?: string;
  enderecoDetalhado?: StructuredAddress;
}

export interface LedgerEntry {
  id: string;
  tipo: EntryType;
  desc: string;
  valor: number;
  venc: string;
  pago: string | null;
  forma?: string | null;
  pixTipo?: string;
  pixChave?: string;
  pagamentoDetalhes?: string;
  /**
   * Exclusive owning company ID (`empresa_id`) of this financial entry.
   * - APEX office entries (including honorários billed by APEX to clients): self-office ID (`apex-proprio`).
   * - External client companies' own payables or receivables: that client's `Client.id`.
   */
  ownerCompanyId?: string;
  cli?: string | null;
  avulsoPagador?: ReceiptPayerOverride;
  forn?: string;
  supplierId?: string;
  fornClientId?: string;
  fornDoc?: string;
  fornTel?: string;
  fornEmail?: string;
  fornEnd?: string;
  fornEnderecoDetalhado?: StructuredAddress;
  categoria?: string;
  documentoRef?: string;
  competencia?: string;
  centroCusto?: string;
  observacoes?: string;
  mid?: string;
  rnum?: string;
  robs?: string;
  rdoc?: string;
  baixas?: PartialSettlement[];
  baixadoPor?: string;
  baixadoEmIso?: string;
  /** Marks an internal intercompany operation between APEX (as client company) and APEX (as accounting office). */
  operacaoInterna?: boolean;
  /** Links the paired receivable <-> payable counterpart for APEX intercompany accounting service charges. */
  linkedEntryId?: string;
  modelo?: boolean;
}

export type PlanBillingCycle = 'mensal' | 'trimestral' | 'semestral' | 'anual';
export type PlanAdjustmentIndex = 'IGPM' | 'IPCA' | 'INPC' | 'Salario Minimo' | 'Fixo';

export interface PlanPriceTier {
  id: string;
  r: string;
  valor: number;
}

export interface Plan {
  id: string;
  nome: string;
  desc: string;
  publicoAlvo?: string;
  periodicidade?: PlanBillingCycle;
  reajusteIndice?: PlanAdjustmentIndex;
  beneficios?: string[];
  destaque?: boolean;
  status?: 'ativo' | 'arquivado';
  precos: PlanPriceTier[];
}

export type DigitalSignatureStatus =
  | 'nao_solicitada'
  | 'pendente_assinatura'
  | 'assinado';

export type DigitalSignatureMethod = 'eletronica' | 'a1' | 'a3';

export interface SignaturePlacement {
  /** 1-based page index (0 or undefined = last page) */
  page: number;
  /** Horizontal position (0..100% from left edge of page) */
  xPercent: number;
  /** Vertical position (0..100% from top edge of page) */
  yPercent: number;
  /** Width of visible stamp relative to page width (18..55%) */
  widthPercent: number;
  /** Height of visible stamp relative to page height (6..18%) */
  heightPercent: number;
}

export interface CertificateReplacementRecord {
  id: string;
  replacedAtIso: string;
  replacedBy: string;
  reason?: string;
  previousLabel: string;
  previousSubjectCn: string;
  previousDocumentNumber?: string;
  previousIssuerCn: string;
  previousSerialNumber?: string;
  previousValidFromIso?: string;
  previousValidToIso?: string;
}

export type CertificateUsageAction =
  | 'cadastro'
  | 'substituicao'
  | 'assinatura_a1'
  | 'preparo_a3'
  | 'importacao_a3'
  | 'definir_padrao'
  | 'erro_validacao'
  | 'exclusao';

export interface CertificateUsageLogEntry {
  id: string;
  timestampIso: string;
  action: CertificateUsageAction;
  status: 'sucesso' | 'bloqueado' | 'erro';
  certType: 'a1' | 'a3';
  certId?: string;
  certLabel: string;
  actorName: string;
  actorRole?: string;
  companyId?: string;
  companyName?: string;
  documentName?: string;
  protocol?: string;
  ip?: string;
  detail?: string;
}

export interface HostedA1CertificateMeta {
  id: string;
  label: string;
  fileName: string;
  subjectCn: string;
  documentNumber?: string;
  issuerCn: string;
  serialNumber: string;
  validFromIso: string;
  validToIso: string;
  fingerprintSha256: string;
  uploadedAtIso: string;
  updatedAtIso?: string;
  uploadedBy?: string;
  companyId?: string;
  companyName?: string;
  isDemo?: boolean;
  isDefault?: boolean;
  usageCount?: number;
  lastUsedAtIso?: string;
  replacementHistory?: CertificateReplacementRecord[];
}

export interface A3SigningPreferences {
  defaultProvider: 'token_usb_pkcs11' | 'assinador_serpro' | 'gov_br_externo';
  defaultTokenLabel?: string;
  defaultSignerName?: string;
  defaultSignerDoc?: string;
  defaultIssuerCn?: string;
  defaultValidFrom?: string;
  defaultValidTo?: string;
  companyId?: string;
  companyName?: string;
  updatedAtIso?: string;
  updatedBy?: string;
  defaultStampSize?: 'compacto' | 'padrao' | 'amplo';
  savedPlacement?: SignaturePlacement;
  savedPlacementUpdatedAtIso?: string;
  replacementHistory?: CertificateReplacementRecord[];
}

export interface DigitalSignatureAuditRecord {
  protocolo: string;
  status: DigitalSignatureStatus;
  metodo?: DigitalSignatureMethod;
  token: string;
  solicitadoEmIso: string;
  solicitadoPor: string;
  signatarioNome: string;
  signatarioDoc?: string;
  signatarioEmail?: string;
  signatarioTel?: string;
  mensagemSolicitacao?: string;
  assinadoEmIso?: string;
  signatarioIp?: string;
  userAgent?: string;
  hashSha256?: string;
  certificadoId?: string;
  certificadoCn?: string;
  certificadoEmissor?: string;
  certificadoSerial?: string;
  certificadoValidadeAte?: string;
  cmsSignatureBase64?: string;
  placement?: SignaturePlacement;
  signedDocId?: string;
  signedDocName?: string;
  auditDocId?: string;
  auditDocName?: string;
  consentimentoAceito?: boolean;
}

export interface SignedDocumentLogItem {
  id: string;
  protocolo: string;
  clientId?: string;
  clientName: string;
  sourceDocId?: string;
  sourceDocName: string;
  signedDocId?: string;
  signedDocName: string;
  auditDocId?: string;
  auditDocName?: string;
  metodo: DigitalSignatureMethod;
  signatarioNome: string;
  signatarioDoc?: string;
  certificadoCn?: string;
  certificadoEmissor?: string;
  certificadoSerial?: string;
  assinadoEmIso: string;
  signatarioIp: string;
  hashSha256: string;
  cmsSignatureBase64?: string;
  placement?: SignaturePlacement;
}

export type ContractStatus =
  | 'ativo'
  | 'pendente'
  | 'vencido'
  | 'suspenso'
  | 'cancelado';

export interface ContractPlanSnapshot {
  planId: string;
  planNome: string;
  planDesc: string;
  publicoAlvo?: string;
  beneficios: string[];
  periodicidade?: PlanBillingCycle;
  reajusteIndice?: PlanAdjustmentIndex;
  faixaLabel?: string;
  valorMensal: number;
  capturedAt: string;
}

export type ContractHistoryEventType =
  | 'contratacao'
  | 'alteracao_plano'
  | 'edicao_contrato'
  | 'renovacao'
  | 'reajuste'
  | 'status'
  | 'encerramento'
  | 'associacao_cliente';

export interface ContractPlanHistoryRecord {
  id: string;
  data: string;
  tipo: ContractHistoryEventType;
  planoAnteriorId?: string;
  planoAnteriorNome?: string;
  planoAnteriorValor?: number;
  planoAnteriorBeneficios?: string[];
  planoNovoId?: string;
  planoNovoNome?: string;
  planoNovoValor?: number;
  statusAnterior?: ContractStatus;
  statusNovo?: ContractStatus;
  responsavel?: string;
  observacao?: string;
}

export interface ContractRenewalRecord {
  id: string;
  data: string;
  mesesAdicionados: number;
  vigenciaAnterior?: string;
  novaVigencia?: string;
  valorMensal: number;
  responsavel?: string;
  observacao?: string;
  tipo?: 'renovacao' | 'vigencia' | 'reajuste';
}

export interface Contract {
  id: string;
  codigo?: string;
  cli: string;
  pl: string;
  desc: string;
  valor: number;
  dia: number;
  criadoEm?: string;
  dataContratacao?: string;
  inicioVigencia?: string;
  prazoMeses?: number;
  fim?: string;
  formaPagamento?: string;
  reajusteIndice?: PlanAdjustmentIndex;
  ultimoReajusteEm?: string;
  observacoes?: string;
  status?: ContractStatus;
  planoSnapshot?: ContractPlanSnapshot;
  historicoPlanos?: ContractPlanHistoryRecord[];
  tituloContrato?: string;
  textoContrato?: string;
  contratoAtualizadoEm?: string;
  encerradoEm?: string;
  motivoEncerramento?: string;
  renovacoes?: ContractRenewalRecord[];
  assinaturaDigital?: DigitalSignatureAuditRecord;
  modelo?: boolean;
}

export type DocCategory = 'doc' | 'guia' | 'recibo';
export type DocDirection = 'r' | 'e';

export interface DocumentItem {
  id: string;
  cli: string;
  contractId?: string;
  nome: string;
  aid: string;
  url: string;
  tam: number;
  tipo?: 'doc' | 'recibo';
  cat?: DocCategory;
  tp?: string;
  dir?: DocDirection;
  ref?: string;
  desc?: string;
  venc?: string;
  valor?: number;
  gst?: 'p' | 'g' | '';
  vis?: boolean;
  visibilidade?: InformationVisibility;
  conferencia?: ReviewConferenceStatus;
  origem?: 'escritorio' | 'cliente';
  cadastradoPor?: string;
  atualizadoPor?: string;
  atualizadoEm?: string;
  conferidoPor?: string;
  conferidoEm?: string;
  data: string;
  subst?: string;
  driveFileId?: string;
  driveWebViewLink?: string;
  assinaturaDigital?: DigitalSignatureAuditRecord;
}

export interface DocumentType {
  id: string;
  nome: string;
  cat: 'doc' | 'guia';
  multi: boolean;
  rl?: string;
  rt?: 'date' | 'text';
}

export type PortalRequestStatus =
  | 'pendente'
  | 'em_analise'
  | 'aguardando_complementacao'
  | 'aprovado'
  | 'indeferido'
  | 'bloqueado';

export interface PortalRequestHistoryEvent {
  id: string;
  emIso: string;
  tipo:
    | 'solicitacao_criada'
    | 'analise_iniciada'
    | 'complementacao_solicitada'
    | 'complementacao_enviada'
    | 'aprovada'
    | 'indeferida'
    | 'notificacao_enviada';
  ator: string;
  descricao: string;
  statusAnterior?: PortalRequestStatus;
  statusNovo?: PortalRequestStatus;
}

export interface DeliveryAttemptRecord {
  id: string;
  emIso: string;
  canal: 'email' | 'sms';
  destinoMascarado: string;
  status: 'sent' | 'provider_unconfigured' | 'failed';
  provider?: string;
  detalhe?: string;
}

export interface PortalRequest {
  id: string;
  protocolo?: string;
  tipoSolicitacao?: 'usuario_externo' | 'portal_empresa';
  categoriaSolicitacao?: 'portal_cliente_cadastro' | 'outra_liberacao';
  nome: string;
  doc: string;
  tel: string;
  email: string;
  cargo?: string;
  loginDesejado?: string;
  passwordSalt?: string;
  passwordHash?: string;
  papelSugerido?: Exclude<UserRole, 'auditor'>;
  allowedModulesSugeridos?: SystemModuleKey[];
  empresa: string;
  empresaInformada?: string;
  empresaDoc?: string;
  empresaOrigemLinkId?: string;
  endereco?: string;
  enderecoDetalhado?: StructuredAddress;
  criado: string;
  status: PortalRequestStatus;
  cli?: string;
  approvedUserId?: string;
  approvedUserCode?: string;
  observacaoMaster?: string;
  solicitacaoComplementacao?: string;
  complementacaoSolicitadaEm?: string;
  complementacaoEnviadaEm?: string;
  motivoIndeferimento?: string;
  historicoEventos?: PortalRequestHistoryEvent[];
  notificacoesEntrega?: DeliveryAttemptRecord[];
  perm: PortalPermissions;
  portalToken?: string;
  por?: string;
  em?: string;
}

export interface ClientUploadItem {
  id: string;
  reqId: string;
  cli: string;
  n: string;
  aid: string;
  u: string;
  t: number;
  dt: string;
  tp: string;
  enviadoPor?: string;
  conferencia?: ReviewConferenceStatus;
  conferidoPor?: string;
  conferidoEm?: string;
  observacaoConferencia?: string;
  driveFileId?: string;
  driveWebViewLink?: string;
}

export type PdfFooterAlignment = 'esquerda' | 'centro' | 'direita';

export type DocumentThemeId =
  | 'contabil_classico'
  | 'branco'
  | 'colorido'
  | 'auditoria_esmeralda'
  | 'juridico_grafite'
  | 'corporativo_bordo';

export interface PdfFooterConfig {
  ativo?: boolean;
  textoPrincipal?: string;
  textoSecundario?: string;
  exibirContato?: boolean;
  exibirEndereco?: boolean;
  exibirNumeracao?: boolean;
  alinhamento?: PdfFooterAlignment;
}

export interface ProviderConfig {
  nome: string;
  contador: string;
  cpf: string;
  contato: string;
  email: string;
  endereco: string;
  enderecoDetalhado?: StructuredAddress;
  cidade: string;
  pixTipo: string;
  pixChave: string;
  pixNome: string;
  pixChaves?: Partial<Record<PixKeyType, string>>;
  meiosPagamento?: string[];
  brand?: BrandSettings;
  assinaturaManualUrl?: string;
  assinaturaManualNome?: string;
  pdfFooter?: PdfFooterConfig;
  pdfTheme?: DocumentThemeId;
  receiptModel?: 'padrao' | 'classico' | 'fundo_branco' | 'colorido' | 'executivo';
  receiptAccentColor?: string;
}

export interface TaxObligationTemplate {
  codigo: string;
  nome: string;
  diaVencimento: number;
  antecedenciaDias: number;
  ativo?: boolean;
  observacao?: string;
  competenciasPagas?: string[];
}

export type ScheduledBackupFrequency = 'diario' | 'semanal' | 'mensal';
export type ScheduledBackupFormat = 'json' | 'csv' | 'ambos';
export type ScheduledCsvScope =
  | 'todos_contabeis'
  | 'lancamentos_contabeis'
  | 'financeiro'
  | 'fiscal'
  | 'clientes'
  | 'pessoal';

export interface ScheduledBackupExecutionFile {
  name: string;
  format: 'json' | 'csv';
  sizeBytes: number;
  fileId?: string;
  webViewLink?: string;
}

export interface ScheduledBackupExecutionLog {
  id: string;
  executedAtIso: string;
  trigger: 'agendado' | 'manual';
  format: ScheduledBackupFormat;
  folderName: string;
  files: ScheduledBackupExecutionFile[];
  status: 'sucesso' | 'erro' | 'pendente_auth';
  message?: string;
}

export interface ScheduledBackupConfig {
  enabled: boolean;
  autoSyncOnChange?: boolean;
  frequency: ScheduledBackupFrequency;
  timeOfDay: string;
  dayOfWeek?: number;
  dayOfMonth?: number;
  format: ScheduledBackupFormat;
  csvScope: ScheduledCsvScope;
  targetMode: 'apex_folder' | 'root' | 'custom_folder';
  customFolderId?: string;
  customFolderName?: string;
  lastRunAtIso?: string;
  lastRunStatus?: 'sucesso' | 'erro' | 'pendente_auth';
  lastRunSummary?: string;
  nextRunAtIso?: string;
  lastAutoSyncAtIso?: string;
  lastAutoSyncFileId?: string;
  lastAutoSyncFileName?: string;
  lastAutoSyncWebViewLink?: string;
  history?: ScheduledBackupExecutionLog[];
}

export interface DriveAutoRestoreConfig {
  enabled: boolean;
  targetEmail: string;
  lastRestoredFileId?: string;
  lastRestoredFileName?: string;
  lastRestoredAtIso?: string;
}

export interface MonthlyPendingEmailLogItem {
  id: string;
  competencia: string;
  sentAtIso: string;
  clientId: string;
  clientName: string;
  recipientEmail: string;
  receivablesCount: number;
  receivablesTotal: number;
  pendingDocsCount: number;
  status: 'enviado' | 'erro';
  messageId?: string;
  errorMessage?: string;
}

export interface MonthlyPendingEmailConfig {
  enabled: boolean;
  dayOfMonth: number;
  includeClientsWithoutPending?: boolean;
  lastSentMonth?: string;
  history?: MonthlyPendingEmailLogItem[];
}

export type AlertChannel = 'email' | 'portal' | 'whatsapp';
export type AlertCategory =
  | 'impostos'
  | 'contas_receber'
  | 'contas_pagar'
  | 'resumo_mensal'
  | 'documentos';
export type AlertNotificationStatus = 'enviado' | 'agendado' | 'erro';

export interface AlertRemindersConfig {
  taxDaysBefore: number;
  taxToleranceDays: number;
  receivableDaysBefore: number;
  payableDaysBefore: number;
  sendOnDueDate: boolean;
  sendOverdueFollowup: boolean;
  overdueFollowupDays: number;
  quietWeekendDispatch: boolean;
  customScheduleDays: number[];
  defaultChannels: {
    email: boolean;
    portal: boolean;
    whatsapp: boolean;
  };
}

export interface ClientNotificationLogItem {
  id: string;
  sentAtIso: string;
  clientId: string;
  clientName: string;
  recipientContact: string;
  category: AlertCategory;
  channel: AlertChannel;
  subject: string;
  summary: string;
  referenceCode?: string;
  dueDate?: string;
  amount?: number;
  daysBeforeDue?: number;
  status: AlertNotificationStatus;
  triggeredBy?: string;
  messageId?: string;
  errorMessage?: string;
  modelo?: boolean;
}

export interface AppConfig {
  padrao: PortalPermissions;
  prest: ProviderConfig;
  taxDefaults?: TaxObligationTemplate[];
  taxToleranceDays?: number;
  payableAlertDays?: number;
  receivableAlertDays?: number;
  alertReminders?: AlertRemindersConfig;
  scheduledBackup?: ScheduledBackupConfig;
  driveAutoRestore?: DriveAutoRestoreConfig;
  monthlyPendingEmail?: MonthlyPendingEmailConfig;
  a3Preferences?: A3SigningPreferences;
  certificateAlertDays?: number;
  radarNiches?: RadarNicheDefinition[];
}

export interface AuditLogItem {
  id: string;
  q: string;
  a: string;
  t: number;
  empresaId?: string;
  empresaNome?: string;
}

export interface TeamMember {
  id: string;
  codigo?: string;
  nome: string;
  docTipo?: UserDocType;
  documento?: string;
  user: string;
  email?: string;
  telefone?: string;
  cargo?: string;
  papel: UserRole;
  empresaId?: string;
  allowedModules?: SystemModuleKey[];
  ativo?: boolean;
  failedLoginAttempts?: number;
  lockedByFailedAttempts?: boolean;
  lockedAt?: number;
  twoFactorEnabled?: boolean;
  twoFactorChannel?: PasswordRecoveryChannel;
  isAccountant?: boolean;
  crc?: string;
  accountantDefault?: boolean;
  permissions?: Partial<StaffPermissions>;
  assinaturaManualUrl?: string;
  assinaturaManualNome?: string;
  assinaturaManualAtualizadaEm?: string;
  ultimoAcesso: number;
  criadoEm?: string;
}

export interface Accountant {
  id: string;
  nome: string;
  crc: string;
  cpf: string;
  cargo?: string;
  email?: string;
  telefone?: string;
  padrao?: boolean;
  ativo: boolean;
  criadoEm: string;
}

export type ContractAlterationOption =
  | 'endereco'
  | 'razao_social'
  | 'objeto_cnae'
  | 'capital_social'
  | 'socios'
  | 'administracao'
  | 'pro_labore'
  | 'filial'
  | 'prazo_exercicio'
  | 'consolidacao';

export type ContractTemplateType =
  | 'constituicao'
  | 'alteracao_contratual_completa'
  | 'alteracao_endereco'
  | 'capital_social'
  | 'socios'
  | 'transformacao_ei_ltda'
  | 'transformacao_ltda_ei'
  | 'distrato_social'
  | 'abertura_filial'
  | 'cessao_quotas'
  | 'acordo_socios'
  | 'prestacao_servicos_contabeis'
  | 'prestacao_servicos_geral'
  | 'locacao_comercial'
  | 'parceria_comercial'
  | 'confissao_divida'
  | 'nda_confidencialidade'
  | 'procuracao_empresarial';

export type GeneratedContractStatus =
  | 'rascunho'
  | 'aguardando_assinatura'
  | 'assinado';

export interface ContractPartnerInput {
  id: string;
  nome: string;
  cpf: string;
  rg?: string;
  nacionalidade?: string;
  estadoCivil?: string;
  profissao?: string;
  endereco?: string;
  quotas: number;
  valorQuotas: number;
  percentual: number;
  administrador?: boolean;
  acao?: 'remanescente' | 'ingressante' | 'retirante';
}

export interface ContractGeneratorFormData {
  template: ContractTemplateType;
  alteracoesSelecionadas?: ContractAlterationOption[];
  clientId: string;
  accountantId: string;
  razaoSocial: string;
  nomeFantasia: string;
  cnpj: string;
  nire: string;
  naturezaJuridica: string;
  objetoSocial: string;
  cidadeForo: string;
  dataDocumento: string;
  enderecoAtual: string;
  enderecoAnterior: string;
  novoEndereco: string;
  consolidarContrato: boolean;
  capitalAtual: number;
  capitalNovo: number;
  formaIntegralizacao: string;
  valorQuota: number;
  sociosMovimentacao: 'admissao' | 'retirada' | 'cessao' | 'composicao';
  novaRazaoSocial: string;
  novoNomeFantasia?: string;
  titularNome: string;
  titularCpf: string;
  titularRg: string;
  titularEndereco: string;
  observacoesAdicionais: string;
  socios: ContractPartnerInput[];
  prestadoraNome?: string;
  prestadoraDoc?: string;
  prestadoraEndereco?: string;
  tomadorRepresentante?: string;
  tomadorRepresentanteCpf?: string;
  honorariosMensais?: number;
  diaVencimentoHonorarios?: number;
  vigenciaContrato?: string;
  indiceReajuste?: string;
  escopoServicosContabeis?: string;
  proLaboreValor?: string;
  filialTipoOperacao?: 'abertura' | 'encerramento' | 'alteracao';
  filialCnpj?: string;
  filialEndereco?: string;
  filialObjeto?: string;
  prazoDuracaoNovo?: string;
  motivoDistrato?: string;
  responsavelPassivoNome?: string;
  responsavelPassivoDoc?: string;
  guardaLivrosLocal?: string;
  contraparteNome?: string;
  contraparteDoc?: string;
  contraparteEndereco?: string;
  contraparteRepresentante?: string;
  contraparteRepresentanteCpf?: string;
  imovelEndereco?: string;
  imovelMatricula?: string;
  valorTotalOuMensal?: number;
  quantidadeParcelas?: number;
  formaPagamentoGeral?: string;
  multaContratualPercent?: number;
  prazoSigiloAnos?: number;
  poderesProcuracao?: string;
  validadeProcuracao?: string;
}

export interface GeneratedContractRecord {
  id: string;
  numero: string;
  template: ContractTemplateType;
  titulo: string;
  clientId: string;
  clientName: string;
  accountantId?: string;
  accountantName: string;
  accountantCrc: string;
  accountantCpf?: string;
  status: GeneratedContractStatus;
  assinadoPorClienteEm?: string;
  assinadoPorContadorEm?: string;
  assinanteCliente?: string;
  assinaturaDigital?: DigitalSignatureAuditRecord;
  docId?: string;
  createdAt: string;
  formData: ContractGeneratorFormData;
  renderedText: string;
}

export type HrContractType =
  | 'clt'
  | 'experiencia'
  | 'prazo_determinado'
  | 'intermitente'
  | 'tempo_parcial'
  | 'estagio'
  | 'temporario'
  | 'aprendiz'
  | 'pj';
export type HrEmployeeStatus =
  | 'em_admissao'
  | 'ativo'
  | 'ferias'
  | 'afastado'
  | 'em_rescisao'
  | 'desligado';
export type HrRequestType = 'admissao' | 'rescisao';
export type HrRequestStatus = 'pendente' | 'em_analise' | 'concluido' | 'cancelado';
export type HrTerminationReason =
  | 'sem_justa_causa'
  | 'pedido_demissao'
  | 'acordo'
  | 'termino_contrato'
  | 'justa_causa'
  | 'rescisao_antecipada_empregador'
  | 'rescisao_antecipada_empregado'
  | 'antecipada_empregador'
  | 'antecipada_empregado'
  | 'rescisao_indireta'
  | 'morte_empregado'
  | 'culpa_reciproca';
export type HrNoticeType = 'trabalhado' | 'indenizado' | 'dispensado';
export type HrActor = 'empresa' | 'escritorio';

export interface HrDependent {
  id: string;
  nome: string;
  cpf?: string;
  dataNascimento: string;
  parentesco: 'filho' | 'conjuge' | 'pais' | 'tutelado' | 'outro';
  deducaoIrrf: boolean;
  salarioFamilia: boolean;
  invalido?: boolean;
  certidaoNascimentoOk?: boolean;
  cadernetaVacinaOk?: boolean;
  comprovanteEscolarOk?: boolean;
}

export interface HrBankDetails {
  banco?: string;
  agencia?: string;
  conta?: string;
  tipoConta?: 'corrente' | 'poupanca' | 'salario';
  pixChave?: string;
}

export interface HrBenefitsConfig {
  valeTransporte?: boolean;
  vtValorMensal?: number;
  valeAlimentacao?: boolean;
  vaValorMensal?: number;
  vaDescontoMensal?: number;
  valeRefeicao?: boolean;
  vrValorMensal?: number;
  vrDescontoMensal?: number;
  planoSaude?: boolean;
  planoSaudeDesconto?: number;
  planoOdonto?: boolean;
  planoOdontoDesconto?: number;
  seguroVida?: boolean;
  seguroVidaDesconto?: number;
  auxilioCreche?: boolean;
  auxilioCrecheValor?: number;
  outrosBeneficios?: string;
}

export type HrFunctionalEventType =
  | 'admissao'
  | 'alteracao_cadastral'
  | 'alteracao_contratual'
  | 'reajuste_salarial'
  | 'promocao'
  | 'ferias'
  | 'afastamento'
  | 'retorno_afastamento'
  | 'rescisao'
  | 'esocial';

export interface HrFunctionalHistoryEvent {
  id: string;
  data: string;
  tipo: HrFunctionalEventType;
  descricao: string;
  valorAnterior?: number;
  valorNovo?: number;
  cargoAnterior?: string;
  cargoNovo?: string;
  usuario: string;
  protocoloEsocial?: string;
}

export interface HrAttachment {
  id: string;
  nome: string;
  categoria: string;
  referencia?: string;
  aid: string;
  url: string;
  tam: number;
  enviadoPor: HrActor;
  data: string;
  driveFileId?: string;
  driveWebViewLink?: string;
}

export interface HrEmployee {
  id: string;
  cli: string;
  matricula?: string;
  nome: string;
  nomeSocial?: string;
  cpf: string;
  rg?: string;
  pis?: string;
  ctps?: string;
  ctpsSerie?: string;
  ctpsUf?: string;
  dataNascimento?: string;
  sexo?: 'M' | 'F' | 'O';
  estadoCivil?: string;
  grauInstrucao?: string;
  nacionalidade?: string;
  nomeMae?: string;
  email?: string;
  telefone?: string;
  endereco?: string;
  enderecoDetalhado?: StructuredAddress;
  cargo: string;
  funcao?: string;
  cbo?: string;
  departamento?: string;
  sindicato?: string;
  estabelecimento?: string;
  lotacaoTributaria?: string;
  categoriaEsocial?: string;
  tipoContrato: HrContractType;
  tipoSalario?: 'mensal' | 'horista' | 'comissionista' | 'pro_labore';
  dataAdmissao: string;
  salario: number;
  jornada?: string;
  cargaHorariaMensal?: number;
  insalubridadeGrau?: 'nenhum' | 'minimo' | 'medio' | 'maximo';
  periculosidade?: boolean;
  bancoDados?: string;
  dadosBancarios?: HrBankDetails;
  dependentes?: number;
  dependentesSalarioFamilia?: number;
  dependentesLista?: HrDependent[];
  valeTransporte?: boolean;
  valeAlimentacao?: boolean;
  beneficios?: HrBenefitsConfig;
  historicoFuncional?: HrFunctionalHistoryEvent[];
  contratoExperienciaDias?: number;
  contratoExperienciaFim?: string;
  prorrogacaoExperienciaFim?: string;
  dataFimExperiencia1?: string;
  dataFimExperiencia2?: string;
  dataTerminoContrato?: string;
  checklistAdmissao?: Record<string, boolean>;
  checklistAdmissional?: Record<string, boolean>;
  pensaoAlimenticiaValor?: number;
  pensaoAlimenticiaPercent?: number;
  emprestimoConsignadoValor?: number;
  emprestimoConsignadoParcela?: number;
  escalaTrabalho?:
    | 'padrao_44h'
    | 'escala_12x36'
    | 'revezamento'
    | 'tempo_parcial'
    | 'intermitente'
    | '5x2'
    | '6x1'
    | '12x36'
    | 'padrao'
    | 'parcial';
  cctId?: string;
  ratEmpresa?: number;
  fapEmpresa?: number;
  ratAliquota?: number;
  fapFator?: number;
  pcd?: boolean;
  status: HrEmployeeStatus;
  dataDesligamento?: string;
  observacoes?: string;
  documentos: HrAttachment[];
  origem: HrActor;
  criadoEm: string;
  atualizadoEm?: string;
  modelo?: boolean;
}

export interface HrRequest {
  id: string;
  tipo: HrRequestType;
  cli: string;
  employeeId?: string;
  funcionarioNome: string;
  funcionarioCpf?: string;
  cargo?: string;
  salario?: number;
  dataPrevista: string;
  motivoRescisao?: HrTerminationReason;
  avisoPrevio?: HrNoticeType;
  observacoes?: string;
  anexos: HrAttachment[];
  status: HrRequestStatus;
  solicitadoPor: HrActor;
  solicitanteNome?: string;
  criadoEm: string;
  atualizadoEm?: string;
  responsavelEscritorio?: string;
  retornoEscritorio?: string;
}

export interface HrMonthlyPayroll {
  id: string;
  cli: string;
  competencia: string;
  titulo: string;
  valorTotal?: number;
  colaboradoresCount?: number;
  observacoes?: string;
  nome: string;
  aid: string;
  url: string;
  tam: number;
  enviadoPor: HrActor;
  data: string;
  vis?: boolean;
  driveFileId?: string;
  driveWebViewLink?: string;
}

export type DpPayrollBatchKind =
  | 'mensal'
  | 'complementar'
  | 'adiantamento'
  | 'decimo_terceiro_1'
  | 'decimo_terceiro_2'
  | 'ferias'
  | 'pro_labore';

export type DpPayrollBatchStatus = 'rascunho' | 'previa' | 'conferida' | 'fechada';

export interface HrPayrollRubricLine {
  codigo: string;
  descricao: string;
  referencia: string;
  provento: number;
  desconto: number;
}

export interface HrPayrollEmployeeLine {
  employeeId: string;
  matricula?: string;
  nome: string;
  cpf: string;
  cargo: string;
  tipoContrato: HrContractType;
  salarioBase: number;
  diasTrabalhados?: number;
  horasExtras50Valor: number;
  horasExtras100Valor: number;
  dsrValor: number;
  adicionalNoturnoValor: number;
  comissoesValor: number;
  insalubridadeValor: number;
  periculosidadeValor: number;
  outrosAdicionaisValor: number;
  salarioFamiliaValor?: number;
  salarioFamiliaCotas?: number;
  salarioMaternidadeValor?: number;
  sobreavisoValor?: number;
  quebraCaixaValor?: number;
  premioValor?: number;
  premioIsentoValor?: number;
  auxilioCrecheValor?: number;
  faltasDesconto: number;
  dsrFaltasDesconto?: number;
  atrasosDesconto: number;
  adiantamentoDesconto: number;
  valeTransporteDesconto: number;
  valeAlimentacaoDesconto?: number;
  planoSaudeDesconto: number;
  pensaoAlimenticiaDesconto?: number;
  consignadoDesconto?: number;
  outrosDescontos: number;
  totalProventos: number;
  totalDescontos: number;
  valorLiquido: number;
  baseInss: number;
  valorInss: number;
  baseIrrf: number;
  valorIrrf: number;
  faixaIrrf: string;
  baseFgts: number;
  valorFgts: number;
  inssPatronal: number;
  ratValor: number;
  terceirosValor: number;
  itens: HrPayrollRubricLine[];
  alertasLegais: string[];
  memoriaCalculo?: string[];
}

export interface HrPayrollBatch {
  id: string;
  cli: string;
  competencia: string;
  tipo: DpPayrollBatchKind;
  status: DpPayrollBatchStatus;
  regimeTributario: TaxRegime;
  vigenciaAplicada?: string;
  vigenciaId?: string;
  linhas: HrPayrollEmployeeLine[];
  totalProventos: number;
  totalDescontos: number;
  totalLiquido: number;
  totalSalarioFamilia?: number;
  totalSalarioMaternidade?: number;
  totalInssSegurados: number;
  totalInssPatronal: number;
  totalRatTerceiros: number;
  totalIrrf: number;
  totalFgts: number;
  custoTotalEmpresa: number;
  alertasLegais: string[];
  pagamentoStatus?: 'calculada' | 'aprovada' | 'fechada' | 'paga';
  pagoEm?: string;
  dataPagamento?: string;
  pagoPor?: string;
  contabilizadoEm?: string;
  contabilizadoPor?: string;
  contabilizadoJournalIds?: string[];
  reaberturas?: Array<{ data: string; usuario: string; motivo: string }>;
  criadoPor: string;
  criadoEm: string;
  atualizadoEm: string;
  fechadoPor?: string;
  fechadoEm?: string;
  observacoes?: string;
}

export interface HrTimeRecord {
  id: string;
  cli: string;
  employeeId: string;
  competencia: string;
  horasNormais: number;
  horasExtras50: number;
  horasExtras100: number;
  adicionalNoturnoHoras: number;
  sobreavisoHoras?: number;
  faltasDias: number;
  dsrFaltasDias?: number;
  descontarDsrFaltas?: boolean;
  atrasosMinutos: number;
  comissoesValor: number;
  premioValor?: number;
  quebraCaixaValor?: number;
  diferencaSalarialValor?: number;
  outrosAdicionaisValor: number;
  adiantamentoValor: number;
  pensaoAlimenticiaValor?: number;
  consignadoValor?: number;
  outrosDescontosValor: number;
  bancoHorasSaldoAnterior: number;
  bancoHorasCredito: number;
  bancoHorasDebito: number;
  bancoHorasSaldoAtual: number;
  escalaAplicada?: string;
  origemImportacao?: 'manual' | 'afd' | 'aej';
  inconsistenciasPonto?: string[];
  observacoes?: string;
  atualizadoEm: string;
  atualizadoPor: string;
}

export type HrVacationStatus = 'programada' | 'em_gozo' | 'concluida' | 'vencida' | 'cancelada';

export interface HrVacationRecord {
  id: string;
  cli: string;
  employeeId: string;
  funcionarioNome: string;
  inicioAquisitivo: string;
  fimAquisitivo: string;
  limiteConcessivo: string;
  inicioGozo: string;
  fimGozo: string;
  diasGozo: number;
  abonoPecuniarioDias: number;
  adiantar13: boolean;
  valorFerias: number;
  tercoConstitucional: number;
  valorAbono: number;
  tercoAbono: number;
  valorAdiantamento13: number;
  valorInss: number;
  valorIrrf: number;
  valorFgts: number;
  valorLiquido: number;
  feriasEmDobro?: boolean;
  emDobro?: boolean;
  valorDobra?: number;
  valorDobraIndenizatoria?: number;
  mediaVariaveis?: number;
  coletivas?: boolean;
  coletiva?: boolean;
  parcelaFracionamento?: 1 | 2 | 3;
  fracionamento?: 1 | 2 | 3;
  prazoPagamento?: string;
  status: HrVacationStatus;
  observacoes?: string;
  criadoEm: string;
  criadoPor: string;
}

export type HrLeaveReason =
  | 'auxilio_doenca'
  | 'acidente_trabalho'
  | 'licenca_maternidade'
  | 'licenca_paternidade'
  | 'servico_militar'
  | 'licenca_sem_vencimento'
  | 'outros';

export interface HrLeaveRecord {
  id: string;
  cli: string;
  employeeId: string;
  funcionarioNome: string;
  motivo: HrLeaveReason;
  codigoEsocial: string;
  dataInicio: string;
  dataPrevisaoRetorno?: string;
  dataRetornoEfetivo?: string;
  diasEmpresa: number;
  cid?: string;
  numeroBeneficioInss?: string;
  status: 'ativo' | 'encerrado';
  observacoes?: string;
  criadoEm: string;
  criadoPor: string;
}

export type HrTerminationStatus = 'em_calculo' | 'conferida' | 'homologada' | 'paga' | 'cancelada';

export interface HrTerminationRecord {
  id: string;
  cli: string;
  employeeId: string;
  funcionarioNome: string;
  funcionarioCpf: string;
  cargo: string;
  dataAdmissao: string;
  dataAviso: string;
  dataDesligamento: string;
  dataProjetadaAviso?: string;
  prazoPagamento: string;
  motivo: HrTerminationReason;
  avisoPrevio: HrNoticeType;
  diasAvisoPrevio: number;
  saldoSalario: number;
  avisoPrevioIndenizado: number;
  indenizacaoArt479?: number;
  descontoArt480?: number;
  mediaVariaveis?: number;
  decimoTerceiroProporcional: number;
  feriasVencidasComTerco: number;
  feriasProporcionaisComTerco: number;
  multaFgtsPercent: number;
  saldoFgtsBase: number;
  multaFgtsValor: number;
  fgtsRescisorioMes?: number;
  descontoAvisoPrevio: number;
  valorInss: number;
  valorIrrf: number;
  outrosDescontos: number;
  totalProventos: number;
  totalDescontos: number;
  valorLiquidoTrct: number;
  eventoEsocialAplicavel?: 'S-2299' | 'S-2399';
  direitoSeguroDesemprego?: boolean;
  memoriaCalculo?: string[];
  status: HrTerminationStatus;
  observacoes?: string;
  criadoEm: string;
  criadoPor: string;
}

export type EsocialEventCode =
  | 'S-1000'
  | 'S-1005'
  | 'S-1010'
  | 'S-1020'
  | 'S-2190'
  | 'S-2200'
  | 'S-2205'
  | 'S-2206'
  | 'S-2210'
  | 'S-2220'
  | 'S-2230'
  | 'S-2240'
  | 'S-2298'
  | 'S-2299'
  | 'S-2300'
  | 'S-2399'
  | 'S-1200'
  | 'S-1202'
  | 'S-1210'
  | 'S-1298'
  | 'S-1299'
  | 'S-3000'
  | 'S-2500'
  | 'S-2501';

export type EsocialEventStatus =
  | 'pendente_validacao'
  | 'validado_pronto'
  | 'erro_validacao'
  | 'aguardando_envio_oficial'
  | 'rejeitado_governo'
  | 'transmitido_confirmado'
  | 'retificado';

export interface HrEsocialEvent {
  id: string;
  cli: string;
  empresaNome: string;
  empresaDocumento: string;
  codigoEvento: EsocialEventCode;
  descricaoEvento: string;
  employeeId?: string;
  funcionarioNome?: string;
  funcionarioCpf?: string;
  competencia: string;
  ambiente: 'producao' | 'producao_restrita';
  certificadoId?: string;
  certificadoTitular?: string;
  procuracaoInfo?: string;
  status: EsocialEventStatus;
  protocolo?: string;
  recibo?: string;
  xmlPayload: string;
  validacoes: string[];
  rejeicoes: string[];
  mensagemRetorno?: string;
  tentativas: number;
  criadoEm: string;
  atualizadoEm: string;
  criadoPor: string;
}

export type HrChargeKind =
  | 'fgts_digital'
  | 'fgts_rescisorio'
  | 'dctfweb_inss'
  | 'irrf_folha'
  | 'esocial_fechamento'
  | 'obrigacao_acessoria';

export type HrChargeStatus =
  | 'calculada'
  | 'declarada'
  | 'pendente'
  | 'gerada'
  | 'transmitida'
  | 'paga'
  | 'vencida';

export interface HrChargeGuide {
  id: string;
  cli: string;
  competencia: string;
  tipo: HrChargeKind;
  titulo: string;
  orgao: string;
  valor: number;
  vencimento: string;
  status: HrChargeStatus;
  protocolo?: string;
  portalUrl?: string;
  payrollBatchId?: string;
  observacoes?: string;
  atualizadoEm: string;
  atualizadoPor: string;
}

export interface HrUnionConvention {
  id: string;
  cli: string; // 'global' or client id
  sindicatoNome: string;
  sindicatoCnpj?: string;
  categoriaProfissional?: string;
  abrangenciaTerritorial?: string;
  vigenciaInicio: string;
  vigenciaFim: string;
  dataBaseMes: number | string; // 1..12 or '01'..'12'
  pisoSalarial: number;
  reajustePercent?: number;
  horaExtraUtilPercent?: number; // e.g., 50, 60
  horaExtraDomFerPercent?: number; // e.g., 100
  adicionalHoraExtra50Percent?: number;
  adicionalHoraExtra100Percent?: number;
  adicionalNoturnoPercent?: number; // e.g., 20, 25
  beneficiosObrigatorios?: string;
  contribuicoesPrevistas?: string;
  conferidaEnquadramento?: boolean;
  conferidoPelaEquipe?: boolean;
  conferidoPor?: string;
  conferidoEm?: string;
  ativa?: boolean;
  documentoNome?: string;
  observacoes?: string;
  criadoEm?: string;
  criadoPor?: string;
  atualizadoEm?: string;
  atualizadoPor?: string;
}

export type HrSstRecordKind =
  | 'pgr'
  | 'pcmso'
  | 'ltcat'
  | 'aso'
  | 'aso_admissional'
  | 'aso_periodico'
  | 'aso_retorno'
  | 'aso_mudanca_risco'
  | 'aso_demissional'
  | 'cat'
  | 'ppp'
  | 'treinamento_nr'
  | 'epi';

export type HrSstRecordType = HrSstRecordKind;

export interface HrSstRecord {
  id: string;
  cli: string;
  employeeId?: string;
  funcionarioNome?: string;
  tipo: HrSstRecordKind;
  titulo: string;
  clinicaOuResponsavelTecnico?: string;
  clinicaOuResponsavel?: string;
  crmOuCrea?: string;
  crmOuRegistro?: string;
  dataRealizacao?: string;
  dataEmissao?: string;
  dataValidade?: string;
  apto?: boolean;
  resultadoAso?: 'apto' | 'inapto' | 'apto_restricao' | 'apto_com_restricoes';
  status?: 'vigente' | 'vencido';
  riscoOcupacional?: string;
  eventoEsocial?: 'S-2210' | 'S-2220' | 'S-2240';
  numeroCat?: string;
  dadosSensiveisRestritos?: boolean;
  dadoSensivelLgpd?: boolean;
  observacoes?: string;
  criadoEm: string;
  criadoPor: string;
}

export interface HrLaborProcessRecord {
  id: string;
  cli: string;
  employeeId?: string;
  reclamanteNome: string;
  numeroProcesso: string;
  varaTrabalho?: string;
  tipo: 'reclamatoria' | 'acordo_judicial' | 'pensao_judicial' | 'fiscalizacao_mte';
  valorCondenacaoOuAcordo: number;
  dataDecisao: string;
  eventoEsocial?: 'S-2500' | 'S-2501';
  protocoloS2500?: string;
  protocoloS2501?: string;
  status: 'em_andamento' | 'acordo_ativo' | 'liquidado' | 'arquivado';
  observacoes?: string;
  criadoEm: string;
  criadoPor: string;
}

export interface HrOfficeTaskItem {
  id: string;
  cli?: string;
  titulo: string;
  tipo?: 'admissao' | 'folha' | 'ferias' | 'rescisao' | 'esocial' | 'sst' | 'convencao' | 'geral';
  categoria?: 'admissao' | 'folha' | 'ferias' | 'rescisao' | 'esocial' | 'sst' | 'convencao' | 'geral';
  responsavel: string;
  prazo?: string;
  vencimento?: string;
  prioridade: 'alta' | 'media' | 'baixa';
  status: 'pendente' | 'em_andamento' | 'concluida';
  checklist?: Array<{ id: string; texto: string; feito: boolean }>;
  observacoes?: string;
  criadoEm: string;
  criadoPor?: string;
}

export type HrDocCategory = 'admissao' | 'contrato' | 'rescisao' | 'declaracao' | 'sst';

export interface HrGeneratedDocHistory {
  id: string;
  cli: string;
  employeeId?: string;
  funcionarioNome?: string;
  categoria: HrDocCategory;
  modeloId?: string;
  templateId?: string;
  titulo: string;
  versao?: string;
  formato: 'pdf' | 'doc';
  emitidoPor?: string;
  emitidoEm?: string;
  geradoPor?: string;
  geradoEm?: string;
}

export interface HrAuditLogItem {
  id: string;
  cli: string;
  empresaNome: string;
  usuario: string;
  papel: string;
  operacao: string;
  moduloInterno: string;
  alvo?: string;
  detalhes?: string;
  timestamp: number;
  dataIso: string;
}

export type BookkeepingType = 'entrada' | 'saida';
export type BookkeepingStatus = 'efetivado' | 'previsto';
export type BookkeepingRecurrence = 'unico' | 'semanal' | 'mensal' | 'anual';

export interface BookkeepingEntry {
  id: string;
  cli: string;
  data: string;
  competencia?: string;
  tipo: BookkeepingType;
  status?: BookkeepingStatus;
  categoria: string;
  centroCusto?: string;
  descricao: string;
  contraparte?: string;
  contraparteDoc?: string;
  conta?: string;
  documentoRef?: string;
  forma?: string;
  recorrencia?: BookkeepingRecurrence;
  tags?: string;
  valor: number;
  origem?: 'escritorio' | 'empresa';
  observacoes?: string;
  anexoAid?: string;
  anexoNome?: string;
  anexoUrl?: string;
  modelo?: boolean;
  billId?: string;
  settlementId?: string;
  intercompanyOpId?: string;
  baixadoPor?: string;
  baixadoEmIso?: string;
}

export type ClientFinancialBillType = 'pagar' | 'receber';

export interface ClientBillSettlement {
  id: string;
  data: string;
  valor: number;
  forma?: string;
  obs?: string;
  cashEntryId?: string;
  syncedFromIntercompany?: boolean;
  baixadoPor?: string;
  baixadoEmIso?: string;
  reciboNumero?: string;
}

export interface ClientFinancialBill {
  id: string;
  cli: string;
  tipo: ClientFinancialBillType;
  descricao: string;
  contraparte?: string;
  contraparteDoc?: string;
  contraparteClienteId?: string;
  contraparteFornecedorId?: string;
  contraparteEmpresaId?: string;
  intercompanyOpId?: string;
  linkedBillId?: string;
  categoria: string;
  valor: number;
  valorPago?: number;
  baixas?: ClientBillSettlement[];
  vencimento: string;
  pagoEm?: string | null;
  baixadoPor?: string;
  baixadoEmIso?: string;
  canceladoEm?: string | null;
  motivoCancelamento?: string;
  formaPagamento?: string;
  documentoRef?: string;
  observacoes?: string;
  origem?: 'empresa' | 'escritorio' | 'interempresa';
  criadoPor?: string;
  atualizadoEm?: string;
  cashEntryId?: string;
  reciboNumero?: string;
  reciboId?: string;
}

export type DocRequestStatus = 'pendente' | 'recebido';

export interface ClientDocRequest {
  id: string;
  cli: string;
  titulo: string;
  tipoId?: string;
  prazo?: string;
  observacao?: string;
  status: DocRequestStatus;
  criadoEm: string;
  recebidoEm?: string;
}

export interface TaxObligationReminder {
  id: string;
  cli: string;
  codigo: string;
  nome: string;
  diaVencimento: number;
  antecedenciaDias: number;
  valorEstimado?: number;
  ativo: boolean;
  competenciasPagas?: string[];
  observacao?: string;
  modelo?: boolean;
}

export type RecurringTaskFrequency = 'semanal' | 'mensal' | 'trimestral' | 'anual';
export type RecurringTaskCategory = 'folha' | 'fiscal' | 'contabil' | 'financeiro' | 'societario';

export interface RecurringTask {
  id: string;
  cli: string;
  titulo: string;
  categoria: RecurringTaskCategory;
  descricao?: string;
  frequencia: RecurringTaskFrequency;
  diaVencimento: number;
  mesAnual?: number;
  diaSemana?: number;
  antecedenciaDias: number;
  responsavel?: string;
  ativo: boolean;
  concluidos: string[];
  criadoEm: string;
  modelo?: boolean;
}

export type ClientChatSenderRole = 'contador' | 'cliente';
export type ClientChatTopic = 'geral' | 'documento' | 'solicitacao' | 'guia';

export interface ClientChatMessage {
  id: string;
  cli: string;
  senderRole: ClientChatSenderRole;
  senderName: string;
  topic: ClientChatTopic;
  refLabel?: string;
  text: string;
  createdAt: number;
  modelo?: boolean;
}

export type AccountGroup =
  | 'ativo'
  | 'passivo'
  | 'pl'
  | 'receita'
  | 'custo'
  | 'despesa';

export type AccountNature = 'devedora' | 'credora';

export interface ChartAccount {
  id: string;
  cli: string; // '__default__' or client id
  codigo: string;
  nome: string;
  grupo: AccountGroup;
  natureza: AccountNature;
  analitica: boolean;
  paiCodigo?: string;
  ativo?: boolean;
}

export type JournalLineType = 'D' | 'C';

export interface JournalEntryLine {
  id: string;
  accountId: string;
  accountCode: string;
  accountName: string;
  tipo: JournalLineType;
  valor: number;
  historicoLinha?: string;
}

export type JournalEntryOrigin =
  | 'manual'
  | 'ofx'
  | 'fiscal'
  | 'folha'
  | 'abertura'
  | 'escrituracao'
  | 'financeiro'
  | 'encerramento'
  | 'portal_cliente'
  | 'estorno';

export type CompanySize = 'mei' | 'me' | 'epp' | 'medio' | 'grande';
export type CompanyActivitySector = 'servicos' | 'comercio' | 'industria' | 'misto' | 'agronegocio';
export type AccountingStandardCode =
  | 'itg_1000'
  | 'nbc_tg_1002'
  | 'nbc_tg_1001'
  | 'nbc_tg_1000'
  | 'nbc_tg_completa';
export type RecognitionBasis = 'competencia' | 'caixa';
export type TaxFilingPeriodicity = 'mensal' | 'trimestral' | 'anual';

export type AccountingWorkflowStatus =
  | 'recebida'
  | 'aguardando_conferencia'
  | 'pendente_informacao'
  | 'em_conferencia'
  | 'aprovada'
  | 'processada'
  | 'corrigida_estornada';

export type AccountingIntakeCategory =
  | 'venda'
  | 'recebimento'
  | 'compra'
  | 'despesa'
  | 'pagamento'
  | 'conta_pagar'
  | 'conta_receber'
  | 'movimentacao_bancaria'
  | 'retirada_socio'
  | 'contratacao_desligamento'
  | 'documento_fiscal'
  | 'nota_comprovante'
  | 'outra_solicitacao';

export type AccountingFunctionalArea = 'contabil' | 'fiscal' | 'pessoal' | 'financeiro';

export interface AccountingIntakeHistoryItem {
  id: string;
  dataHora: string;
  usuario: string;
  papel: 'cliente' | 'contador';
  acao: string;
  deStatus?: AccountingWorkflowStatus;
  paraStatus: AccountingWorkflowStatus;
  observacao?: string;
}

export interface AccountingIntakeRecord {
  id: string;
  cli: string;
  competencia: string; // YYYY-MM
  dataEvento: string; // YYYY-MM-DD
  categoria: AccountingIntakeCategory;
  areaDestino: AccountingFunctionalArea;
  titulo: string;
  descricao: string;
  contraparte?: string;
  documentoRef?: string;
  formaPagamento?: string;
  valor: number;
  anexoId?: string;
  anexoNome?: string;
  anexoTipo?: string;
  origemAtor: 'cliente' | 'contador';
  enviadoPor: string;
  enviadoEm: string;
  status: AccountingWorkflowStatus;
  responsavel?: string;
  debitAccountId?: string;
  creditAccountId?: string;
  solicitacaoComplemento?: string;
  respostaCliente?: string;
  conferidoPor?: string;
  conferidoEm?: string;
  aprovadoPor?: string;
  aprovadoEm?: string;
  processadoPor?: string;
  processadoEm?: string;
  journalEntryId?: string;
  reversalJournalEntryId?: string;
  linkedModuleRef?: string;
  justificativaCorrecao?: string;
  historico: AccountingIntakeHistoryItem[];
}

export type MonthlyClosingStepKey =
  | 'recebimento_documentos'
  | 'conferencia_notas'
  | 'conciliacao_bancaria'
  | 'validacao_receitas_despesas'
  | 'folha_pagamento'
  | 'apuracao_tributos'
  | 'escrituracao_contabil'
  | 'conferencia_balancete'
  | 'validacao_demonstracoes'
  | 'conferencia_obrigacoes'
  | 'liberacao_relatorios';

export interface MonthlyClosingStepState {
  key: MonthlyClosingStepKey;
  concluido: boolean;
  validadoPor?: string;
  validadoEm?: string;
  observacao?: string;
}

export interface MonthlyClosingReopenLog {
  id: string;
  dataHora: string;
  usuario: string;
  justificativa: string;
}

export interface MonthlyClosingRecord {
  id: string; // `${cli}::${competencia}`
  cli: string;
  competencia: string; // YYYY-MM
  status: 'aberto' | 'em_fechamento' | 'fechado';
  responsavel?: string;
  steps: MonthlyClosingStepState[];
  fechadoPor?: string;
  fechadoEm?: string;
  normativeSnapshotVersions?: Record<string, string>;
  reaberturas?: MonthlyClosingReopenLog[];
  atualizadoEm: string;
}

export type NormativeRuleScope = 'contabil' | 'tributario' | 'sped' | 'trabalhista';

export interface NormativeRuleVersionLog {
  versao: string;
  dataAlteracao: string;
  usuario: string;
  resumo: string;
  vigenciaInicio: string;
  vigenciaFim?: string;
}

export interface NormativeRuleRecord {
  id: string;
  codigo: string;
  titulo: string;
  escopo: NormativeRuleScope;
  orgao: string;
  regimesAplicaveis: TaxRegime[];
  portesAplicaveis?: CompanySize[];
  vigenciaInicio: string; // YYYY-MM
  vigenciaFim?: string; // YYYY-MM (undefined = vigente)
  versao: string;
  ativo: boolean;
  descricao: string;
  impactoDemonstracoes?: string;
  impactoObrigacoes?: string;
  atualizadoPor?: string;
  atualizadoEm?: string;
  historicoAlteracoes?: NormativeRuleVersionLog[];
}

export interface JournalEntry {
  id: string;
  cli: string;
  data: string;
  competencia?: string;
  numero?: string;
  historico: string;
  documentoRef?: string;
  origem?: JournalEntryOrigin;
  intakeId?: string;
  sourceActorRole?: 'cliente' | 'contador';
  enviadoPor?: string;
  conferidoPor?: string;
  aprovadoPor?: string;
  processadoPor?: string;
  estornado?: boolean;
  estornoDeId?: string;
  estornadoPorId?: string;
  justificativaEstorno?: string;
  ofxFitId?: string;
  autoSourceKey?: string;
  lines: JournalEntryLine[];
  criadoEm: string;
  modelo?: boolean;
}

export interface BalanceBookTerms {
  livroNumero: string;
  tituloLivro: string;
  nire: string;
  juntaComercial: string;
  exercicioInicio: string;
  exercicioFim: string;
  cidade: string;
  dataEmissao: string;
  socioNome: string;
  socioCpf: string;
  socioCargo: string;
  contadorNome: string;
  contadorCrc: string;
  contadorCpf: string;
  totalFolhas?: number;
  textoAbertura: string;
  textoEncerramento: string;
}

export type OfficialBookKind = 'diario' | 'balanco' | 'balanco_abertura' | 'razao';

export interface IssuedAccountingBookRecord {
  id: string;
  numero: number;
  numeroFormatado: string;
  ordemNaSequencia: number;
  tipo: OfficialBookKind;
  titulo: string;
  exercicioInicio: string;
  exercicioFim: string;
  totalFolhas: number;
  emitidoEm: string;
  origem: 'encerramento' | 'emissao_pdf' | 'manual';
  textoAbertura: string;
  textoEncerramento: string;
  nire?: string;
  juntaComercial?: string;
}

export interface ClientBookNumberingRegistry {
  primeiroLivroNumero: number;
  controleAutomatico: boolean;
  primeiroLivroEditadoEm?: string;
  livrosEmitidos: IssuedAccountingBookRecord[];
}

export interface ExplanatoryNoteItem {
  id: string;
  numero: string;
  titulo: string;
  conteudo: string;
}

export interface ClientExplanatoryNotes {
  exercicio: string;
  normaAplicada: string;
  atualizadoEm: string;
  itens: ExplanatoryNoteItem[];
}

export interface OfxBankTransaction {
  fitid: string;
  type: string;
  data: string;
  valor: number;
  nome: string;
  memo: string;
  checknum?: string;
}

export type FiscalInvoiceModel = 'NFe' | 'NFSe';
export type FiscalInvoiceDirection = 'entrada' | 'saida';

export interface FiscalInvoice {
  id: string;
  cli: string;
  modeloXml: FiscalInvoiceModel;
  direcao: FiscalInvoiceDirection;
  numero: string;
  serie?: string;
  chaveAcesso?: string;
  dataEmissao: string;
  competencia: string;
  emitenteNome: string;
  emitenteDoc: string;
  destinatarioNome: string;
  destinatarioDoc: string;
  naturezaOperacao?: string;
  cfop?: string;
  valorProdutos: number;
  valorServicos: number;
  valorTotal: number;
  vICMS: number;
  vIPI: number;
  vPIS: number;
  vCOFINS: number;
  vISS: number;
  vIR: number;
  vCSLL: number;
  vINSS: number;
  arquivoNome?: string;
  observacoes?: string;
  criadoEm: string;
  modelo?: boolean;
}

export type SimplesAnexo = 'I' | 'II' | 'III' | 'IV' | 'V';

export interface MeiMonthlyRevenueReport {
  id: string;
  cli: string;
  competencia: string; // YYYY-MM
  comercioSemNf: number;
  comercioComNf: number;
  industriaSemNf: number;
  industriaComNf: number;
  servicosSemNf: number;
  servicosComNf: number;
  despesasComprovadas?: number;
  observacoes?: string;
  atualizadoEm: string;
}

export type InventoryClassification =
  | 'mercadoria_revenda'
  | 'materia_prima'
  | 'produto_elaboracao'
  | 'produto_acabado'
  | 'insumo_consumo';

export interface InventoryItem {
  id: string;
  cli: string;
  dataBase: string; // YYYY-MM-DD (e.g. 2026-12-31)
  codigo: string;
  descricao: string;
  ncm?: string;
  classificacao: InventoryClassification;
  unidade: string;
  quantidade: number;
  valorUnitario: number;
  observacao?: string;
  atualizadoEm: string;
}

export type PayrollCalcKind =
  | 'mensal'
  | 'complementar'
  | 'pro_labore'
  | 'ferias'
  | 'decimo_terceiro_1'
  | 'decimo_terceiro_2';

export type SupportTicketCategory =
  | 'duvida'
  | 'fiscal'
  | 'pessoal'
  | 'contabil'
  | 'financeiro'
  | 'integracao'
  | 'melhoria';

export type SupportTicketPriority = 'baixa' | 'media' | 'alta';
export type SupportTicketStatus = 'aberto' | 'em_atendimento' | 'resolvido';

export interface SupportTicket {
  id: string;
  protocolo: string;
  assunto: string;
  categoria: SupportTicketCategory;
  prioridade: SupportTicketPriority;
  status: SupportTicketStatus;
  descricao: string;
  clientId?: string;
  solicitante: string;
  respostaSuporte?: string;
  criadoEm: string;
  atualizadoEm?: string;
}

export type QuoteStatus =
  | 'rascunho'
  | 'pendente'
  | 'aprovado'
  | 'cancelado'
  | 'enviado'
  | 'recusado'
  | 'expirado';

export interface QuoteLineItem {
  id: string;
  descricao: string;
  quantidade: number;
  valorUnitario: number;
}

export interface CommercialQuote {
  id: string;
  numero: string;
  cli?: string;
  issuerClientId?: string;
  destinatarioNome: string;
  destinatarioDoc?: string;
  destinatarioTel?: string;
  destinatarioEmail?: string;
  destinatarioEnd?: string;
  destinatarioEnderecoDetalhado?: StructuredAddress;
  titulo: string;
  itens: QuoteLineItem[];
  desconto: number;
  subtotal: number;
  total: number;
  validadeDias: number;
  dataEmissao: string;
  dataValidade: string;
  formaPagamento?: string;
  pixTipo?: string;
  pixChave?: string;
  pagamentoDetalhes?: string;
  prazoEntrega?: string;
  condicoesPagamento?: string;
  observacoes?: string;
  status: QuoteStatus;
  enviadoParaAreaCliente?: boolean;
  enviadoParaAreaClienteEm?: number;
  enviadoParaAreaClientePor?: string;
  docAreaClienteId?: string;
  criadoPor?: string;
  criadoEm: number;
  modelo?: boolean;
}

export interface ClientIssuedReceipt {
  id: string;
  cli: string;
  numero: string;
  pagadorNome: string;
  pagadorDoc?: string;
  pagadorTel?: string;
  pagadorEmail?: string;
  pagadorEnd?: string;
  pagadorEnderecoDetalhado?: StructuredAddress;
  documentoRef?: string;
  competencia?: string;
  descricao: string;
  valor: number;
  data: string;
  forma: string;
  pixTipo?: string;
  pixChave?: string;
  pagamentoDetalhes?: string;
  observacoes?: string;
  criadoEm: number;
  modelo?: boolean;
}

export type SatisfactionCategory = 'atendimento' | 'agilidade' | 'sistema' | 'geral';

export interface ClientSatisfactionFeedback {
  id: string;
  cli: string;
  nota: number;
  categoria: SatisfactionCategory;
  comentario?: string;
  respondidoPor?: string;
  criadoEm: number;
}

export type CertidaoSearchKind = 'cnpj' | 'cpf' | 'ie';

export type CertidaoTypeId =
  | 'cnd_federal'
  | 'crf_fgts'
  | 'cndt_trabalhista'
  | 'cnd_estadual'
  | 'sintegra_ccc'
  | 'cnd_municipal'
  | 'cartao_cnpj'
  | 'simples_nacional'
  | 'falencia_judicial'
  | 'junta_comercial';

export interface CertidaoRecord {
  id: string;
  clientId?: string;
  clientName: string;
  searchKind: CertidaoSearchKind;
  documento: string;
  inscricaoEstadual?: string;
  uf?: string;
  municipio?: string;
  situacaoCadastral?: string;
  certidaoId: CertidaoTypeId;
  certidaoNome: string;
  orgao: string;
  esfera: 'Federal' | 'Estadual' | 'Municipal' | 'Trabalhista' | 'Judicial' | 'Societária';
  protocolo: string;
  codigoVerificacao: string;
  statusEmissao: 'emitida_sistema' | 'aguardando_portal' | 'anexada_oficial';
  emitidaEm: string;
  validaAte: string;
  portalUrl: string;
  fonteConsulta: string;
  docAreaClienteId?: string;
  aid?: string;
  fileName?: string;
  observacao?: string;
  criadoEm: number;
}

export type AccountantPortalCategory =
  | 'receita_ecac'
  | 'trabalhista_dp'
  | 'fiscal_sped'
  | 'societario_redesim'
  | 'conselhos_indices'
  | 'personalizados';

export interface AccountantPortalLink {
  id: string;
  sigla: string;
  nome: string;
  orgao: string;
  categoria: AccountantPortalCategory;
  url: string;
  descricao: string;
  exigeCertificado?: boolean;
  isCustom?: boolean;
}

export interface AppState {
  c: Client[];
  l: LedgerEntry[];
  m: Contract[];
  d: DocumentItem[];
  pl: Plan[];
  tp: DocumentType[];
  rn?: number;
  modelo?: number;
  plSeed?: number;
  tpSeed?: number;
  t?: number;
  config: AppConfig;
  portalRequests: PortalRequest[];
  clientUploads: ClientUploadItem[];
  hrEmployees: HrEmployee[];
  hrRequests: HrRequest[];
  hrPayrolls?: HrMonthlyPayroll[];
  hrPayrollBatches?: HrPayrollBatch[];
  hrTimeRecords?: HrTimeRecord[];
  hrVacations?: HrVacationRecord[];
  hrLeaves?: HrLeaveRecord[];
  hrTerminations?: HrTerminationRecord[];
  hrEsocialEvents?: HrEsocialEvent[];
  hrCharges?: HrChargeGuide[];
  hrUnionsCct?: HrUnionConvention[];
  hrSstRecords?: HrSstRecord[];
  hrLaborProcesses?: HrLaborProcessRecord[];
  hrOfficeTasks?: HrOfficeTaskItem[];
  hrGeneratedDocs?: HrGeneratedDocHistory[];
  hrAuditLogs?: HrAuditLogItem[];
  bookkeepingEntries: BookkeepingEntry[];
  clientFinancialBills?: ClientFinancialBill[];
  docRequests: ClientDocRequest[];
  taxReminders: TaxObligationReminder[];
  recurringTasks: RecurringTask[];
  clientMessages: ClientChatMessage[];
  chartAccounts?: ChartAccount[];
  journalEntries?: JournalEntry[];
  balanceTermsByClient?: Record<string, BalanceBookTerms>;
  accountingBookRegistryByClient?: Record<string, ClientBookNumberingRegistry>;
  explanatoryNotesByClient?: Record<string, ClientExplanatoryNotes>;
  accountingLockDateByClient?: Record<string, string>;
  accountingIntakes?: AccountingIntakeRecord[];
  monthlyClosings?: MonthlyClosingRecord[];
  normativeRules?: NormativeRuleRecord[];
  fiscalInvoices?: FiscalInvoice[];
  meiMonthlyReports?: MeiMonthlyRevenueReport[];
  inventoryItems?: InventoryItem[];
  importedOfxFitIds?: string[];
  accountants: Accountant[];
  generatedContracts: GeneratedContractRecord[];
  signedDocuments?: SignedDocumentLogItem[];
  quotes?: CommercialQuote[];
  clientIssuedReceipts?: ClientIssuedReceipt[];
  clientFeedbacks?: ClientSatisfactionFeedback[];
  supportTickets?: SupportTicket[];
  notificationHistory?: ClientNotificationLogItem[];
  certidoes?: CertidaoRecord[];
  favoritePortalIds?: string[];
  customPortals?: AccountantPortalLink[];
  completedAgendaKeys?: string[];
  companyBalances?: CompanyBalanceRecord[];
  companyChecklists?: CompanyChecklistItem[];
  radarNicheTagsByUrl?: Record<string, string[]>;
  radarConsumptionLogs?: RadarConsumptionEvent[];
  crmApex?: CrmApexState;
  suppliers?: Supplier[];
  companyCustomers?: CompanyCustomer[];
  reportEmissionHistory?: ReportEmissionRecord[];
  passwordRevocationRequests?: PasswordRevocationRequest[];
  audit: AuditLogItem[];
  team: TeamMember[];
}

export type SupplierPersonType = 'pj' | 'pf';

export type SupplierStatus = 'ativo' | 'homologacao' | 'inativo' | 'bloqueado';

export type SupplierCategory =
  | 'mercadorias'
  | 'servicos'
  | 'tecnologia'
  | 'utilidades'
  | 'logistica'
  | 'imoveis'
  | 'insumos'
  | 'impostos'
  | 'outros';

export type SupplierAccountType = 'corrente' | 'poupanca' | 'pagamento';

export interface SupplierBankInfo {
  banco?: string;
  agencia?: string;
  conta?: string;
  tipoConta?: SupplierAccountType;
  titular?: string;
  titularDoc?: string;
  pixTipo?: PixKeyType;
  pixChave?: string;
  formaPagamentoPadrao?: string;
  prazoPadrao?: string;
  diaVencimentoPadrao?: number;
  limiteCredito?: number;
}

export interface SupplierTaxProfile {
  inscricaoEstadual?: string;
  inscricaoMunicipal?: string;
  regimeTributario?: TaxRegime | 'isento' | 'pessoa_fisica';
  cnaePrincipal?: string;
  retencaoIss?: boolean;
  retencaoIrrf?: boolean;
  retencaoCsrf?: boolean;
  retencaoInss?: boolean;
  contaContabilSugerida?: string;
  centroCustoPadrao?: string;
}

export interface Supplier {
  id: string;
  codigo: string;
  cli?: string;
  visivelPortal?: boolean;
  tipoPessoa: SupplierPersonType;
  razaoSocial: string;
  nomeFantasia?: string;
  documento?: string;
  categoria: SupplierCategory;
  status: SupplierStatus;
  contatoNome?: string;
  contatoCargo?: string;
  telefone?: string;
  whatsapp?: string;
  email?: string;
  emailFinanceiro?: string;
  site?: string;
  endereco?: string;
  enderecoDetalhado?: StructuredAddress;
  dadosBancarios?: SupplierBankInfo;
  dadosFiscais?: SupplierTaxProfile;
  condicoesComerciais?: string;
  observacoes?: string;
  origem?: 'escritorio' | 'cliente';
  criadoEm: string;
  atualizadoEm?: string;
  criadoPor?: string;
  modelo?: boolean;
}

export type CompanyCustomerPersonType = 'pj' | 'pf';

export type CompanyCustomerStatus = 'ativo' | 'inativo';

export type CompanyCustomerCategory =
  | 'comercio'
  | 'servicos'
  | 'industria'
  | 'consumidor_final'
  | 'governo'
  | 'parceiro'
  | 'outros';

export interface CompanyCustomer {
  id: string;
  codigo: string;
  cli: string;
  tipoPessoa: CompanyCustomerPersonType;
  nome: string;
  nomeFantasia?: string;
  documento?: string;
  inscricaoEstadual?: string;
  inscricaoMunicipal?: string;
  categoria: CompanyCustomerCategory;
  status: CompanyCustomerStatus;
  contatoNome?: string;
  telefone?: string;
  whatsapp?: string;
  email?: string;
  endereco?: string;
  enderecoDetalhado?: StructuredAddress;
  condicaoPagamento?: string;
  formaPagamentoPreferencial?: string;
  limiteCredito?: number;
  observacoes?: string;
  linkedOfficeClientId?: string;
  origem?: 'escritorio' | 'cliente';
  criadoEm: string;
  atualizadoEm?: string;
  criadoPor?: string;
  modelo?: boolean;
}

export type PasswordRevocationRequestStatus = 'pendente' | 'revogada' | 'recusada';

export type PasswordRecoveryChannel = 'email' | 'phone';

export interface PasswordRevocationRequest {
  id: string;
  protocolo: string;
  targetUserId?: string;
  targetUserCode?: string;
  targetUserName: string;
  targetLogin: string;
  targetEmail?: string;
  targetPhone?: string;
  empresaId?: string;
  empresaNome?: string;
  motivo: string;
  contatoRetorno?: string;
  canalTentado?: PasswordRecoveryChannel | 'nenhum';
  status: PasswordRevocationRequestStatus;
  createdAt: number;
  resolvedAt?: number;
  resolvedBy?: string;
  observacaoMaster?: string;
}

export interface LocalUser {
  id: string;
  codigo?: string;
  nome: string;
  docTipo?: UserDocType;
  documento?: string;
  email?: string;
  telefone?: string;
  user: string;
  papel: UserRole;
  empresaId?: string;
  allowedModules?: SystemModuleKey[];
  ativo?: boolean;
  mustChangePassword?: boolean;
  firstAccessPending?: boolean;
  firstAccessVerifiedAtIso?: string;
  firstAccessChannel?: 'email' | 'sms' | 'master_assisted';
  /** HMAC-signed hashed token issued by Auditor Master (NEVER stores plaintext OTP) */
  firstAccessMasterToken?: string;
  firstAccessMasterTokenExpiresAt?: number;
  passwordChangedAtIso?: string;
  failedLoginAttempts?: number;
  lockedByFailedAttempts?: boolean;
  lockedAt?: number;
  twoFactorEnabled?: boolean;
  twoFactorChannel?: PasswordRecoveryChannel;
  permissions?: Partial<StaffPermissions>;
  assinaturaManualUrl?: string;
  assinaturaManualNome?: string;
  assinaturaManualAtualizadaEm?: string;
  salt: string;
  h: string;
}

export type MainView =
  | 'painel'
  | 'crm'
  | 'fin'
  | 'fornecedores'
  | 'gestao'
  | 'area'
  | 'apoio'
  | 'inteligencia'
  | 'agenda'
  | 'contabil'
  | 'fiscal'
  | 'rh'
  | 'pessoal'
  | 'relat'
  | 'usuarios'
  | 'configuracoes'
  | 'suporte';
export type ApoioSubView =
  | 'portais'
  | 'certidoes'
  | 'integracoes_api'
  | 'contratos'
  | 'assinatura'
  | 'recibos'
  | 'orcamentos'
  | 'modelos'
  | 'calculadoras'
  | 'agenda';
export type FinanceSubView = 'receber' | 'pagar' | 'planos' | 'conciliacao';
export type ManagementSubView =
  | 'clientes'
  | 'planos'
  | 'visao'
  | 'acomp'
  | 'tarefas'
  | 'checklist'
  | 'acessos';
export type ClientAreaSubView =
  | 'painel_financeiro'
  | 'contas_receber'
  | 'contas_pagar'
  | 'escrituracao'
  | 'clientes'
  | 'fornecedores'
  | 'relatorios_fin'
  | 'docs'
  | 'guias'
  | 'planos_contratos'
  | 'espelho'
  | 'todos'
  | 'rh'
  | 'emissoes'
  | 'experiencia'
  | 'tutoriais';
export type AccountingSubView =
  | 'central'
  | 'lancamentos'
  | 'ofx'
  | 'plano'
  | 'escrituracao'
  | 'contratos_soc'
  | 'relatorios'
  | 'livros'
  | 'fechamento';
export type FiscalSubView = 'notas' | 'apuracao' | 'regimes' | 'inventario' | 'guias';
export type PessoalSubView =
  | 'painel'
  | 'funcionarios'
  | 'admissoes'
  | 'admissoes_contratos'
  | 'pedidos'
  | 'folha'
  | 'folhas'
  | 'ferias_13'
  | 'ferias_decimo'
  | 'ponto'
  | 'rescisoes'
  | 'rescisoes_afastamentos'
  | 'rotinas'
  | 'sst_beneficios'
  | 'encargos'
  | 'esocial'
  | 'documentos'
  | 'calculadora'
  | 'auditoria';
export type SettingsSubView =
  | 'escritorio'
  | 'assinatura'
  | 'notificacoes'
  | 'alertas'
  | 'impostos'
  | 'drive'
  | 'backup';
export type SupportSubView = 'ajuda' | 'gerenciar_tutoriais' | 'chamados' | 'diagnostico';

export type TutorialScope =
  | 'admin_escritorio'
  | 'operacional_escritorio'
  | 'area_cliente'
  | 'compartilhado';

export type TutorialModuleId =
  // Administrativos exclusivos do escritório APEX
  | 'adm_painel'
  | 'adm_crm'
  | 'adm_equipe_auditoria'
  | 'adm_configuracoes'
  | 'adm_solucoes'
  // Operacionais do escritório APEX
  | 'op_clientes_contratos'
  | 'op_contabil'
  | 'op_fiscal'
  | 'op_financeiro_escritorio'
  | 'op_relatorios_agenda'
  // Área do Cliente
  | 'cli_portal_geral'
  | 'cli_documentos_guias'
  | 'cli_fluxo_caixa'
  | 'cli_contas_pagar_receber'
  | 'cli_fornecedores'
  | 'cli_emissoes_proprias'
  | 'cli_radar'
  // Compartilhados escritório <-> cliente
  | 'comp_pessoal_rh'
  | 'comp_planos_contratos'
  | 'comp_conferencia_assinatura'
  | 'comp_atendimento';

export interface TutorialStep {
  id: string;
  titulo: string;
  descricao: string;
  elementoTela: string;
  destaqueVisual: string;
  acaoEsperada: string;
  roteiroAudio: string;
}

export interface TutorialModuleDefinition {
  id: TutorialModuleId;
  titulo: string;
  subtitulo: string;
  scope: TutorialScope;
  ordem: number;
  requiredSystemModule?: SystemModuleKey;
  requiredClientModules?: ClientModuleKey[];
  requiresPortalFlag?: keyof PortalPermissions;
  requiresRadar?: boolean;
  targetMainView?: MainView;
  targetPortalTab?:
    | 'geral'
    | 'pendencias'
    | 'relatorios'
    | 'entradas_saidas'
    | 'contas_pagar'
    | 'contas_receber'
    | 'clientes'
    | 'fornecedores'
    | 'cadastro'
    | 'plano_contrato'
    | 'recibos'
    | 'orcamentos'
    | 'experiencia'
    | 'rh';
  resumo: string;
}

export interface TutorialItem {
  id: string;
  moduleId: TutorialModuleId;
  scope: TutorialScope;
  titulo: string;
  resumo: string;
  duracaoEstimada: string;
  nivel: 'essencial' | 'intermediario' | 'avancado';
  versao: string;
  atualizadoEm: string;
  dicaRapida: string;
  preRequisitos?: string[];
  passos: TutorialStep[];
}

export interface ClientTutorialAccessConfig {
  enabledModules: Record<string, boolean>;
  enabledTutorials: Record<string, boolean>;
  acknowledgedCatalogVersion: string;
  knownTutorialIds: string[];
  updatedAt?: string;
  updatedBy?: string;
}
export type ReportSubView =
  | 'catalogo'
  | 'honorarios'
  | 'resumo'
  | 'r'
  | 'p'
  | 'clientes'
  | 'contratos'
  | 'fiscal_contabil'
  | 'comercial_apoio'
  | 'operacional_cliente'
  | 'dossie_cliente'
  | 'documentos'
  | 'rh'
  | 'historico';
export type UsersSubView = 'equipe' | 'config' | 'audit' | 'audit_detalhada';

export type ReportEmissionContext =
  | 'area_cliente'
  | 'escritorio_em_nome_cliente'
  | 'escritorio_interno'
  | 'apex_proprio';

export type ReportOrientation = 'portrait' | 'landscape';
export type ReportDetailLevel = 'completo' | 'resumido';
export type ReportExportFormat = 'pdf' | 'xlsx' | 'csv' | 'print';

export type ReportModuleCategory =
  | 'financeiro'
  | 'contabilidade'
  | 'pessoal'
  | 'fiscal'
  | 'clientes_contratos'
  | 'comercial_estoque'
  | 'gerencial_documentos';

export interface ReportEmissionRecord {
  id: string;
  reportKey: string;
  reportTitle: string;
  category: ReportModuleCategory;
  context: ReportEmissionContext;
  companyId: string;
  companyName: string;
  companyDoc?: string;
  emittedBy: string;
  emittedAt: string;
  periodLabel: string;
  filtersSummary?: string;
  format: ReportExportFormat;
  detailLevel: ReportDetailLevel;
  orientation: ReportOrientation;
  showLogo: boolean;
  consolidated?: boolean;
  validationCode: string;
  filename: string;
  /** Snapshot of parameters to allow faithful re-emission without altering ledger/accounting entries */
  params?: {
    dateFrom?: string;
    dateTo?: string;
    statusFilter?: string;
    categoryFilter?: string;
    visibleColumns?: string[];
    themeId?: DocumentThemeId;
  };
}

