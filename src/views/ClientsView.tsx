import { FormEvent, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Building2,
  CheckCircle2,
  Copy,
  ExternalLink,
  FileSignature,
  FileText,
  HardDrive,
  LayoutDashboard,
  Link2,
  Mail,
  MessageCircle,
  MoreHorizontal,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  Trash2,
  User,
  UserCheck,
  X,
} from 'lucide-react';
import {
  AccountingStandardCode,
  AccountingSubView,
  AppState,
  Client,
  ClientAreaSubView,
  ClientGranularPermissions,
  ClientStatus,
  ClientUploadItem,
  CompanyActivitySector,
  CompanySize,
  FinanceSubView,
  LocalUser,
  ManagementSubView,
  PlanAdjustmentIndex,
  PortalPermissions,
  PortalRequest,
  RecognitionBasis,
  StructuredAddress,
  TaxFilingPeriodicity,
  TaxRegime,
  UserRole,
} from '../types/apex';
import {
  ACCOUNTING_STANDARD_LABELS,
  COMPANY_ACTIVITY_LABELS,
  COMPANY_SIZE_LABELS,
  inferAccountingStandard,
  inferCompanyActivity,
  inferCompanySize,
  RECOGNITION_BASIS_LABELS,
  TAX_PERIODICITY_LABELS,
} from '../utils/accountingGovernance';
import {
  createEmptyAddress,
  formatStructuredAddress,
  hasStructuredAddressData,
  normalizeStructuredAddress,
  resolveAddressForEdit,
} from '../utils/address';
import {
  detectDocumentKind,
  detectPhoneKind,
  formatBrPhone,
  formatCnae,
  formatCpfOrCnpj,
  onlyDigits,
  validateDocumentByType,
} from '../utils/brDocuments';
import {
  generateNextClientCode,
  validateCustomClientCode,
} from '../utils/entityCodes';
import {
  ClientFilterCriteria,
  ClientQuickPreset,
  ClientSortKey,
  computeClientQuickCounts,
  countActiveClientFilters,
  DEFAULT_CLIENT_FILTERS,
  detectActiveQuickPreset,
  filterAndSortClients,
} from '../utils/clientFilters';
import {
  buildWhatsAppUrl,
  DEFAULT_PERMISSIONS,
  getClientInfo,
  PAYMENT_METHODS,
  PORTAL_PERMISSION_LIST,
} from '../utils/finance';
import {
  computeContractEndDate,
  CONTRACT_STATUS_META,
  createAutomaticClientContract,
  getPrimaryClientContract,
  resolveContractEffectiveStatus,
  resolveContractPlanDisplay,
} from '../utils/clientContractsEngine';
import {
  PLAN_ADJUSTMENT_INDEX_LABELS,
  PLAN_BILLING_CYCLE_LABELS,
} from '../utils/plansAndContracts';
import { isContractActiveForMrr } from '../utils/apexCommandCenter';
import { brl, formatDate, formatFileSize, todayIso, uid } from '../utils/format';
import {
  buildClientPortalLink,
  buildCompanyUserRegistrationLink,
  buildPortalInviteMessage,
  buildPortalRegistrationLink,
  buildPortalRequestLink,
  ensurePortalToken,
  getClientPortalToken,
} from '../utils/portalAccess';
import {
  approveExternalUserRequest,
  blockExternalUserRequest,
  canActorApproveExternalUser,
  isExternalClientCompany,
} from '../utils/externalUserOnboarding';
import { generateTemporaryPassword } from '../utils/passwordRecovery';
import {
  buildRfbSummaryNote,
  lookupCnpjReceitaFederal,
  lookupCpfReceitaFederal,
  RfbCnpjData,
  RfbCpfLookupData,
} from '../utils/receitaFederal';
import { deleteStoredBlob, hashPassword, resolveStoredBlobUrl } from '../utils/storage';
import { downloadDocumentWithRecovery } from '../utils/documentRecovery';
import { ClientDriveSyncHandler, GoogleDriveUser } from '../utils/googleDrive';
import {
  TAX_REGIME_LABELS,
  TAX_REGIME_SHORT_LABELS,
} from '../utils/regimeObligations';
import { isSelfOfficeClient } from '../utils/selfOfficeClient';
import {
  resolveClientGranularPermissions,
  syncLegacyFromGranular,
} from '../utils/governancePermissions';
import { AddressFields } from '../components/AddressFields';
import { ManualSignatureUploadField } from '../components/ManualSignatureUploadField';
import { PreviewTarget } from '../components/FilePreviewModal';
import { GranularPermissionsMatrix } from '../components/GranularPermissionsMatrix';
import { TypedDocumentInput, TypedPhoneInput } from '../components/MaskedInputs';
import { ConfirmDeleteModal, Modal } from '../components/Modal';
import { PortalAccessLabel, StatusLabel } from '../components/StatusBadge';
import { ClientPlansAndContractsPanel } from '../components/ClientPlansAndContractsPanel';
import { IndividualClientDashboardPanel } from '../components/IndividualClientDashboardPanel';
import { UnifiedReportModal } from '../components/UnifiedReportModal';
import { VoiceFormButton } from '../components/VoiceFormButton';
import type { VoiceAppliedResult, VoiceFormContext } from '../types/voiceForm';
import { TutorialAccessManagerPanel } from '../components/TutorialAccessManagerPanel';

export type ClientFichaTab = 'painel' | 'planos_contratos' | 'cadastro';

interface ClientsViewProps {
  state: AppState;
  activeClientId?: string;
  requestedSubTab?: ManagementSubView;
  requestedContractClientId?: string | null;
  requestedClientFichaTab?: ClientFichaTab;
  onClearRequestedContractClientId?: () => void;
  actorName?: string;
  currentUserRole?: UserRole;
  isOriginalMaster?: boolean;
  simulatedRole?: UserRole | null;
  authUsers?: LocalUser[];
  onSyncAuthUsers?: (updater: (prev: LocalUser[]) => LocalUser[]) => void;
  canManagePortal: boolean;
  canDelete: boolean;
  onUpdateState: (updater: (prev: AppState) => AppState, auditAction?: string) => void;
  onNotify: (msg: string, isOk?: boolean) => void;
  onPreviewFile: (target: PreviewTarget) => void;
  onOpenClientSimulator: (clientId: string) => void;
  onGoToClientArea: (clientId: string, subTab?: ClientAreaSubView) => void;
  onSelectContractParcels?: (contractId: string) => void;
  onOpenUsersPermissions?: () => void;
  onOpenPortalRegistration?: (clientId?: string, token?: string) => void;
  onNavigateFinance?: (sub: FinanceSubView) => void;
  onNavigateAccounting?: (clientId?: string, subTab?: AccountingSubView) => void;
  onNavigateFiscal?: (clientId?: string) => void;
  onNavigateHr?: (clientId?: string) => void;
  onOpenClientInCrm?: (clientId: string) => void;
  driveUser?: GoogleDriveUser | null;
  hasDriveToken?: boolean;
  onDriveSignIn?: (loginHint?: string) => Promise<string | null>;
  onDriveTokenExpired?: () => void;
  onOpenClientDriveModal?: (clientId: string) => void;
  onSyncFileToClientDrive?: ClientDriveSyncHandler;
}

const SIT_MAP = {
  dia: { tone: 'success' as const, label: 'Em dia' },
  atraso: { tone: 'danger' as const, label: 'Em atraso' },
  sem: { tone: 'warning' as const, label: 'Sem cobranças' },
  inativo: { tone: 'neutral' as const, label: 'Inativo' },
};

const REQ_STATUS_MAP: Record<
  PortalRequest['status'],
  { tone: 'warning' | 'neutral' | 'success' | 'danger'; label: string }
> = {
  pendente: { tone: 'warning', label: 'Pendente de análise' },
  em_analise: { tone: 'neutral', label: 'Em análise' },
  aguardando_complementacao: { tone: 'warning', label: 'Aguardando dados' },
  aprovado: { tone: 'success', label: 'Aprovada' },
  indeferido: { tone: 'danger', label: 'Indeferida' },
  bloqueado: { tone: 'danger', label: 'Indeferida' },
};

export function ClientsView({
  state,
  activeClientId = '',
  requestedSubTab,
  requestedContractClientId = null,
  requestedClientFichaTab = 'planos_contratos',
  onClearRequestedContractClientId,
  actorName = 'Administrador',
  currentUserRole = 'auditor',
  isOriginalMaster = false,
  simulatedRole = null,
  authUsers = [],
  onSyncAuthUsers,
  canManagePortal,
  canDelete,
  onUpdateState,
  onNotify,
  onPreviewFile,
  onOpenClientSimulator,
  onGoToClientArea,
  onSelectContractParcels,
  onOpenUsersPermissions,
  onOpenPortalRegistration,
  onNavigateFinance,
  onNavigateAccounting,
  onNavigateFiscal,
  onNavigateHr,
  onOpenClientInCrm,
  onOpenClientDriveModal,
  onSyncFileToClientDrive,
}: ClientsViewProps) {
  const today = todayIso();
  const [unifiedReportOpen, setUnifiedReportOpen] = useState(false);
  const [subTab, setSubTab] = useState<'clientes' | 'acessos'>(
    requestedSubTab === 'acessos' ? 'acessos' : 'clientes',
  );
  const [inspectClientId, setInspectClientId] = useState<string | null>(
    requestedContractClientId ||
      (requestedSubTab === 'planos' ? activeClientId || state.c[0]?.id || null : null),
  );
  const [inspectClientTab, setInspectClientTab] = useState<ClientFichaTab>(
    requestedContractClientId
      ? requestedClientFichaTab
      : requestedSubTab === 'planos'
        ? 'planos_contratos'
        : 'painel',
  );

  useEffect(() => {
    if (requestedSubTab) {
      if (requestedSubTab === 'planos') {
        setSubTab('clientes');
        const targetId = activeClientId || state.c[0]?.id || null;
        if (targetId) {
          setInspectClientId(targetId);
          setInspectClientTab('planos_contratos');
        }
      } else {
        setSubTab(requestedSubTab === 'acessos' ? 'acessos' : 'clientes');
      }
    }
  }, [requestedSubTab, activeClientId, state.c]);

  useEffect(() => {
    if (requestedContractClientId) {
      setSubTab('clientes');
      setInspectClientId(requestedContractClientId);
      setInspectClientTab(requestedClientFichaTab || 'painel');
      onClearRequestedContractClientId?.();
    }
  }, [requestedContractClientId, requestedClientFichaTab, onClearRequestedContractClientId]);

  // Filters: Clientes
  const [filters, setFilters] = useState<ClientFilterCriteria>(DEFAULT_CLIENT_FILTERS);
  const [openRowMenuClientId, setOpenRowMenuClientId] = useState<string | null>(null);

  useEffect(() => {
    if (!openRowMenuClientId) return;
    const handleMouseDown = (event: MouseEvent) => {
      const target = event.target as HTMLElement | null;
      if (!target?.closest('[data-client-row-menu]')) {
        setOpenRowMenuClientId(null);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpenRowMenuClientId(null);
    };
    document.addEventListener('mousedown', handleMouseDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleMouseDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [openRowMenuClientId]);

  const updateFilter = <K extends keyof ClientFilterCriteria>(
    key: K,
    value: ClientFilterCriteria[K],
  ) => {
    setFilters((prev) => ({ ...prev, [key]: value }));
  };

  const applyQuickPreset = (preset: ClientQuickPreset) => {
    setFilters((prev) => {
      const base: ClientFilterCriteria = {
        ...DEFAULT_CLIENT_FILTERS,
        sortBy: prev.sortBy,
      };
      if (preset === 'ativos') return { ...base, statusFilter: 'ativo' };
      if (preset === 'atraso') return { ...base, sitFilter: 'atraso' };
      if (preset === 'implantacao') return { ...base, statusFilter: 'em_implantacao' };
      if (preset === 'portal') return { ...base, portalFilter: '1' };
      if (preset === 'inativos') return { ...base, statusFilter: 'inativo' };
      return base;
    });
  };

  // Filters: Acessos ao portal
  const [reqSearch, setReqSearch] = useState('');
  const [reqStatusFilter, setReqStatusFilter] = useState('');

  // Client CRUD modal
  const [clientModal, setClientModal] = useState<{ open: boolean; editing?: Client }>({ open: false });
  const [fCodigo, setFCodigo] = useState('');
  const [fDocType, setFDocType] = useState<'cnpj' | 'cpf'>('cnpj');
  const [fPhoneKind, setFPhoneKind] = useState<'celular' | 'fixo'>('celular');
  const [fNome, setFNome] = useState('');
  const [fDoc, setFDoc] = useState('');
  const [fRegime, setFRegime] = useState<TaxRegime>('simples_nacional');
  const [fCnae, setFCnae] = useState('');
  const [fPorte, setFPorte] = useState<CompanySize>('me');
  const [fAtividade, setFAtividade] = useState<CompanyActivitySector>('servicos');
  const [fEnquadramentoContabil, setFEnquadramentoContabil] =
    useState<AccountingStandardCode>('nbc_tg_1002');
  const [fReconhecimento, setFReconhecimento] = useState<RecognitionBasis>('competencia');
  const [fPeriodicidade, setFPeriodicidade] = useState<TaxFilingPeriodicity>('mensal');
  const [fNaturezaJuridica, setFNaturezaJuridica] = useState('');
  const [fInscricaoEstadual, setFInscricaoEstadual] = useState('');
  const [fInscricaoMunicipal, setFInscricaoMunicipal] = useState('');
  const [fResponsavelContabil, setFResponsavelContabil] = useState('');
  const [fUsaEstoque, setFUsaEstoque] = useState(false);
  const [fPossuiFolha, setFPossuiFolha] = useState(true);
  const [fTel, setFTel] = useState('');
  const [fEmail, setFEmail] = useState('');
  const [fAddress, setFAddress] = useState<StructuredAddress>(createEmptyAddress);
  const [fObs, setFObs] = useState('');
  const [fAssinaturaManualUrl, setFAssinaturaManualUrl] = useState<string | undefined>(undefined);
  const [fAssinaturaManualNome, setFAssinaturaManualNome] = useState('');
  const [fStatus, setFStatus] = useState<ClientStatus>('ativo');
  // Integrated Plan & Automatic Contract fields for Novo Cliente onboarding
  const [fContractPlanId, setFContractPlanId] = useState('');
  const [fContractTierVal, setFContractTierVal] = useState('');
  const [fContractValor, setFContractValor] = useState('');
  const [fContractDia, setFContractDia] = useState('10');
  const [fContractForma, setFContractForma] = useState<string>(PAYMENT_METHODS[0]);
  const [fContractIndice, setFContractIndice] = useState<PlanAdjustmentIndex>('IPCA');
  const [fContractInicio, setFContractInicio] = useState(today);
  const [fContractPrazo, setFContractPrazo] = useState('12');
  const [fContractFim, setFContractFim] = useState('');
  const [fContractObs, setFContractObs] = useState('');
  const [fContractGenParcels, setFContractGenParcels] = useState(true);
  const [rfbLoading, setRfbLoading] = useState(false);
  const [rfbError, setRfbError] = useState('');
  const [rfbCnpjResult, setRfbCnpjResult] = useState<RfbCnpjData | null>(null);
  const [rfbCpfResult, setRfbCpfResult] = useState<RfbCpfLookupData | null>(null);
  const lastAutoCnpjRef = useRef('');

  const activeCatalogPlans = useMemo(() => {
    const active = (state.pl || []).filter((p) => p.status !== 'arquivado');
    return active.length > 0 ? active : state.pl || [];
  }, [state.pl]);

  const selectedOnboardingPlan = useMemo(
    () => (fContractPlanId ? state.pl.find((p) => p.id === fContractPlanId) || null : null),
    [fContractPlanId, state.pl],
  );

  const clientVoiceContext = useMemo<VoiceFormContext>(
    () => ({
      moduleId: 'cliente',
      moduleTitle: 'Clientes',
      operationLabel: clientModal.editing
        ? `Edição de ${clientModal.editing.nome}`
        : 'Cadastro de novo cliente',
      purpose: 'Cadastrar ou atualizar dados cadastrais, tributários, contato e endereço de um cliente (PJ ou PF).',
      todayIso: today,
      fields: [
        {
          key: 'docType',
          label: 'Tipo de Pessoa',
          type: 'select',
          options: [
            { value: 'cnpj', label: 'Pessoa Jurídica (CNPJ)' },
            { value: 'cpf', label: 'Pessoa Física (CPF)' },
          ],
        },
        {
          key: 'doc',
          label: 'CNPJ ou CPF',
          type: 'cpf_cnpj',
          required: true,
        },
        {
          key: 'nome',
          label: 'Razão Social ou Nome Completo',
          type: 'text',
          required: true,
        },
        {
          key: 'regime',
          label: 'Regime Tributário',
          type: 'select',
          options: Object.entries(TAX_REGIME_LABELS).map(([value, label]) => ({
            value,
            label,
          })),
        },
        {
          key: 'cnae',
          label: 'CNAE Principal',
          type: 'text',
        },
        {
          key: 'tel',
          label: 'Telefone / WhatsApp',
          type: 'phone',
        },
        {
          key: 'email',
          label: 'E-mail',
          type: 'email',
        },
        {
          key: 'status',
          label: 'Situação cadastral',
          type: 'select',
          options: [
            { value: 'ativo', label: 'Ativo' },
            { value: 'inativo', label: 'Inativo' },
          ],
        },
        { key: 'cep', label: 'CEP', type: 'text' },
        { key: 'logradouro', label: 'Logradouro / Rua', type: 'text' },
        { key: 'numero', label: 'Número do endereço', type: 'text' },
        { key: 'bairro', label: 'Bairro', type: 'text' },
        { key: 'cidade', label: 'Cidade', type: 'text' },
        { key: 'uf', label: 'UF / Estado (2 letras)', type: 'text' },
        { key: 'obs', label: 'Observações', type: 'textarea' },
      ],
      currentValues: {
        docType: fDocType,
        doc: fDoc,
        nome: fNome,
        regime: fRegime,
        cnae: fCnae,
        tel: fTel,
        email: fEmail,
        status: fStatus,
        cep: fAddress.cep,
        logradouro: fAddress.logradouro,
        numero: fAddress.numero,
        bairro: fAddress.bairro,
        cidade: fAddress.cidade,
        uf: fAddress.uf,
        obs: fObs,
      },
    }),
    [
      clientModal.editing,
      today,
      fDocType,
      fDoc,
      fNome,
      fRegime,
      fCnae,
      fTel,
      fEmail,
      fStatus,
      fAddress,
      fObs,
    ],
  );

  const handleApplyClientVoice = (result: VoiceAppliedResult) => {
    const v = result.nextValues;
    const applied = new Set(result.appliedKeys);

    if (applied.has('docType') && (v.docType === 'cnpj' || v.docType === 'cpf')) {
      setFDocType(v.docType);
    }
    if (applied.has('doc')) {
      const doc = String(v.doc || '');
      if (doc) {
        const kind = detectDocumentKind(doc, fDocType);
        setFDocType(kind);
        setFDoc(formatCpfOrCnpj(doc));
      } else {
        setFDoc('');
      }
    }
    if (applied.has('nome')) setFNome(String(v.nome || ''));
    if (applied.has('regime') && typeof v.regime === 'string' && v.regime in TAX_REGIME_LABELS) {
      setFRegime(v.regime as TaxRegime);
    }
    if (applied.has('cnae')) {
      const c = String(v.cnae || '');
      setFCnae(c ? formatCnae(c) : '');
    }
    if (applied.has('tel')) {
      const tel = String(v.tel || '');
      if (tel) {
        const pk = detectPhoneKind(tel);
        setFPhoneKind(pk);
        setFTel(formatBrPhone(tel, pk));
      } else {
        setFTel('');
      }
    }
    if (applied.has('email')) setFEmail(String(v.email || ''));
    if (applied.has('status') && (v.status === 'ativo' || v.status === 'inativo')) {
      setFStatus(v.status);
    }

    const addrKeys = ['cep', 'logradouro', 'numero', 'bairro', 'cidade', 'uf'] as const;
    if (addrKeys.some((k) => applied.has(k))) {
      setFAddress((prev) => {
        const next = { ...prev };
        for (const k of addrKeys) {
          if (applied.has(k)) {
            const raw = String(v[k] || '');
            next[k] = k === 'uf' ? raw.trim().toUpperCase().slice(0, 2) : raw;
          }
        }
        return next;
      });
    }

    if (applied.has('obs')) setFObs(String(v.obs || ''));
  };

  // Permissions modal
  const [permClient, setPermClient] = useState<Client | null>(null);
  const [permModalTab, setPermModalTab] = useState<'permissoes' | 'tutoriais'>('permissoes');
  const [pActive, setPActive] = useState<ClientStatus>('ativo');
  const [pPortalOn, setPPortalOn] = useState(true);
  const [pFlags, setPFlags] = useState<PortalPermissions>({ ...state.config.padrao });
  const [pGranular, setPGranular] = useState<ClientGranularPermissions>(() =>
    resolveClientGranularPermissions({ pt: undefined }, state.config.padrao),
  );

  // Portal Request Review modal
  const [reviewReq, setReviewReq] = useState<PortalRequest | null>(null);
  const [rStatus, setRStatus] = useState<'pendente' | 'aprovado' | 'bloqueado'>('aprovado');
  const [rClientId, setRClientId] = useState('__new__');
  const [rPerms, setRPerms] = useState<PortalPermissions>({ ...state.config.padrao });

  // New Portal Request registration modal
  const [newReqModalOpen, setNewReqModalOpen] = useState(false);
  const [nrNome, setNrNome] = useState('');
  const [nrDoc, setNrDoc] = useState('');
  const [nrTel, setNrTel] = useState('');
  const [nrPhoneKind, setNrPhoneKind] = useState<'celular' | 'fixo'>('celular');
  const [nrEmail, setNrEmail] = useState('');
  const [nrEmpresa, setNrEmpresa] = useState('');
  const [nrEmpresaDoc, setNrEmpresaDoc] = useState('');
  const [nrEmpDocType, setNrEmpDocType] = useState<'cnpj' | 'cpf'>('cnpj');
  const [nrRfbLoading, setNrRfbLoading] = useState(false);
  const [nrAddress, setNrAddress] = useState<StructuredAddress>(createEmptyAddress);

  // Delete confirmation
  const [deleteTarget, setDeleteTarget] = useState<{ label: string; onConfirm: () => void } | null>(null);

  // Shareable client area link modal (shown after approval or manual click)
  const [sharedPortalModal, setSharedPortalModal] = useState<{
    clientId: string;
    clientName: string;
    clientTel?: string;
    clientEmail?: string;
    url: string;
    inviteMsg: string;
  } | null>(null);

  const activeSubTab: 'clientes' | 'acessos' =
    subTab === 'acessos' && canManagePortal ? 'acessos' : 'clientes';

  const openSharePortalModal = (client: Client, fallbackToken?: string) => {
    const info = getClientInfo(client, state.l, today);
    if (!info.acesso) {
      onNotify('Portal aguardando aceite/liberação do contador para este cliente.');
      return;
    }
    const existingToken = fallbackToken || getClientPortalToken(client, state.portalRequests);
    const token = ensurePortalToken(existingToken);
    if (!client.pt?.token || client.pt.token !== token) {
      onUpdateState((prev) => ({
        ...prev,
        c: prev.c.map((c) =>
          c.id === client.id
            ? {
                ...c,
                pt: {
                  on: c.pt?.on ?? true,
                  p: c.pt?.p || { ...prev.config.padrao },
                  token,
                },
              }
            : c,
        ),
        portalRequests: prev.portalRequests.map((r) =>
          r.cli === client.id && r.status === 'aprovado' && !r.portalToken
            ? { ...r, portalToken: token }
            : r,
        ),
      }));
    }
    const url = buildClientPortalLink(window.location.origin, client.id, token);
    const inviteMsg = buildPortalInviteMessage(client.nome, url, state.config.prest.nome);
    setSharedPortalModal({
      clientId: client.id,
      clientName: client.nome,
      clientTel: client.tel,
      clientEmail: client.email,
      url,
      inviteMsg,
    });
  };

  const handleCopyText = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      onNotify(`${label} copiado.`, true);
    } catch {
      onNotify('Copie o link manualmente no campo abaixo.');
    }
  };

  const applyRfbCnpjDataToForm = (data: RfbCnpjData) => {
    setRfbCnpjResult(data);
    setRfbCpfResult(null);
    setRfbError('');
    if (data.razaoSocial) setFNome(data.razaoSocial);
    if (data.cnpj) setFDoc(data.cnpj);
    if (data.cnaeCodigo) setFCnae(data.cnaeCodigo);
    setFRegime(data.regimeSugerido);
    setFStatus(data.statusSistema);
    if (data.telefone) {
      const detectedKind = detectPhoneKind(data.telefone);
      setFPhoneKind(detectedKind);
      setFTel(formatBrPhone(data.telefone, detectedKind));
    }
    if (data.email) {
      setFEmail(data.email);
    }
    if (hasStructuredAddressData(data.endereco)) {
      setFAddress({
        ...createEmptyAddress(),
        ...data.endereco,
      });
    }
    const rfbNote = buildRfbSummaryNote(data);
    if (rfbNote) {
      setFObs((prev) => {
        const cleanedPrev = prev
          .split('\n')
          .filter((line) => !line.startsWith('[RFB] '))
          .join('\n')
          .trim();
        return cleanedPrev ? `${cleanedPrev}\n[RFB] ${rfbNote}` : `[RFB] ${rfbNote}`;
      });
    }
  };

  const handleLookupClientRfb = async (
    overrideDoc?: string,
    overrideType?: 'cnpj' | 'cpf',
  ) => {
    const docValue = overrideDoc ?? fDoc;
    const typeValue = overrideType ?? fDocType;
    setRfbLoading(true);
    setRfbError('');

    try {
      if (typeValue === 'cnpj') {
        const res = await lookupCnpjReceitaFederal(docValue);
        if (!res.ok) {
          setRfbCnpjResult(null);
          setRfbError(res.message);
          onNotify(res.message);
          return;
        }
        applyRfbCnpjDataToForm(res.data);
        onNotify(
          `Dados atualizados da Receita Federal carregados (${res.data.razaoSocial || res.data.cnpj}).`,
          true,
        );
      } else {
        const res = await lookupCpfReceitaFederal(docValue, state);
        if (!res.ok) {
          setRfbCpfResult(null);
          setRfbError(res.message);
          onNotify(res.message);
          return;
        }
        setRfbCpfResult(res.data);
        setRfbCnpjResult(null);
        setFDoc(res.data.cpfFormatado);
        if (res.data.nome && !fNome.trim()) {
          setFNome(res.data.nome);
        }
        if (res.data.localMatch) {
          const match = res.data.localMatch;
          if (!fNome.trim() && match.nome) setFNome(match.nome);
          if (!fEmail.trim() && match.email) setFEmail(match.email);
          if (!fTel.trim() && match.tel) {
            const pk = detectPhoneKind(match.tel);
            setFPhoneKind(pk);
            setFTel(formatBrPhone(match.tel, pk));
          }
          if (!hasStructuredAddressData(fAddress) && match.endereco) {
            setFAddress({ ...createEmptyAddress(), ...match.endereco });
          }
        }
        onNotify(
          res.data.nome || res.data.localMatch?.nome
            ? `CPF validado na RFB (${res.data.regiaoFiscal.description}) — dados preenchidos.`
            : `CPF válido na Receita Federal (${res.data.regiaoFiscal.description}).`,
          true,
        );
      }
    } finally {
      setRfbLoading(false);
    }
  };

  const handleLookupPortalReqRfb = async () => {
    if (nrEmpDocType === 'cnpj') {
      setNrRfbLoading(true);
      try {
        const res = await lookupCnpjReceitaFederal(nrEmpresaDoc);
        if (!res.ok) {
          onNotify(res.message);
          return;
        }
        setNrEmpresaDoc(res.data.cnpj);
        if (res.data.razaoSocial) setNrEmpresa(res.data.razaoSocial);
        if (res.data.telefone && !nrTel.trim()) {
          const pk = detectPhoneKind(res.data.telefone);
          setNrPhoneKind(pk);
          setNrTel(formatBrPhone(res.data.telefone, pk));
        }
        if (res.data.email && !nrEmail.trim()) setNrEmail(res.data.email);
        if (hasStructuredAddressData(res.data.endereco)) {
          setNrAddress({ ...createEmptyAddress(), ...res.data.endereco });
        }
        onNotify(`Dados da empresa carregados da Receita Federal (${res.data.razaoSocial}).`, true);
      } finally {
        setNrRfbLoading(false);
      }
    } else {
      const res = await lookupCpfReceitaFederal(nrEmpresaDoc, state);
      if (!res.ok) {
        onNotify(res.message);
        return;
      }
      setNrEmpresaDoc(res.data.cpfFormatado);
      if (res.data.localMatch?.nome && !nrEmpresa.trim()) {
        setNrEmpresa(res.data.localMatch.nome);
      }
      onNotify(
        res.data.nome || res.data.localMatch?.nome
          ? `CPF validado na RFB (${res.data.regiaoFiscal.description}) — dados preenchidos.`
          : `CPF válido na Receita Federal (${res.data.regiaoFiscal.description}).`,
        true,
      );
    }
  };

  const openClientDialog = (editing?: Client, triggerAutoRfb = false) => {
    const inferredDocType = detectDocumentKind(editing?.doc, 'cnpj');
    const inferredPhoneKind = detectPhoneKind(editing?.tel);
    const formattedDoc = editing?.doc
      ? formatCpfOrCnpj(editing.doc)
      : '';
    const formattedTel = editing?.tel
      ? formatBrPhone(editing.tel, inferredPhoneKind)
      : '';

    setFCodigo(editing?.codigo || generateNextClientCode(state.c));
    setFDocType(inferredDocType);
    setFPhoneKind(inferredPhoneKind);
    setFNome(editing?.nome || '');
    setFDoc(formattedDoc);
    setFRegime(editing?.regime || 'simples_nacional');
    setFCnae(editing?.cnae ? formatCnae(editing.cnae) : '');
    setFPorte(inferCompanySize(editing));
    setFAtividade(inferCompanyActivity(editing));
    setFEnquadramentoContabil(inferAccountingStandard(editing));
    setFReconhecimento(editing?.regimeReconhecimento || 'competencia');
    setFPeriodicidade(
      editing?.periodicidadeApuracao ||
        (editing?.regime === 'lucro_presumido' ? 'trimestral' : 'mensal'),
    );
    setFNaturezaJuridica(editing?.naturezaJuridica || '');
    setFInscricaoEstadual(editing?.inscricaoEstadual || '');
    setFInscricaoMunicipal(editing?.inscricaoMunicipal || '');
    setFResponsavelContabil(editing?.responsavelContabil || state.config.prest.contador || '');
    setFUsaEstoque(
      editing?.usaEstoque !== undefined
        ? editing.usaEstoque
        : inferCompanyActivity(editing) === 'comercio' ||
            inferCompanyActivity(editing) === 'industria' ||
            inferCompanyActivity(editing) === 'misto',
    );
    setFPossuiFolha(editing?.possuiFolha !== undefined ? editing.possuiFolha : editing?.regime !== 'mei');
    setFTel(formattedTel);
    setFEmail(editing?.email || '');
    setFAddress(resolveAddressForEdit(editing?.enderecoDetalhado, editing?.end));
    setFObs(editing?.obs || '');
    setFAssinaturaManualUrl(editing?.assinaturaManualUrl);
    setFAssinaturaManualNome(editing?.assinaturaManualNome || '');
    setFStatus(
      editing?.st === 'inativo'
        ? 'inativo'
        : editing?.st === 'em_implantacao'
          ? 'em_implantacao'
          : 'ativo',
    );
    if (!editing) {
      const defaultPlan = activeCatalogPlans[0];
      const firstTier = defaultPlan?.precos?.[0];
      setFContractPlanId(defaultPlan?.id || '');
      setFContractTierVal(firstTier ? String(firstTier.valor) : '');
      setFContractValor(firstTier ? String(firstTier.valor) : defaultPlan ? '650' : '');
      setFContractDia('10');
      setFContractForma(PAYMENT_METHODS[0]);
      setFContractIndice(defaultPlan?.reajusteIndice || 'IPCA');
      setFContractInicio(today);
      setFContractPrazo('12');
      setFContractFim(computeContractEndDate(today, 12) || '');
      setFContractObs('');
      setFContractGenParcels(true);
    } else {
      setFContractPlanId('');
    }
    setRfbLoading(false);
    setRfbError('');
    setRfbCnpjResult(null);
    setRfbCpfResult(null);
    lastAutoCnpjRef.current = editing ? onlyDigits(editing.doc) : '';
    setClientModal({ open: true, editing });

    if (triggerAutoRfb && editing?.doc && inferredDocType === 'cnpj') {
      void handleLookupClientRfb(formattedDoc, 'cnpj');
    }
  };

  const handleSaveClient = (e: FormEvent) => {
    e.preventDefault();
    const nome = fNome.trim();
    if (!nome) {
      onNotify(
        fDocType === 'cnpj'
          ? 'Informe a razão social da empresa.'
          : 'Informe o nome completo do cliente.',
      );
      return;
    }

    if (fDoc.trim()) {
      const docCheck = validateDocumentByType(fDoc, fDocType);
      if (docCheck.status === 'invalid') {
        onNotify(docCheck.message);
        return;
      }
    }

    const normAddr = normalizeStructuredAddress(fAddress);
    const hasAddr = hasStructuredAddressData(normAddr);
    const formattedEnd = hasAddr ? formatStructuredAddress(normAddr) : '';

    const editing = clientModal.editing;
    const rawCodeInput = fCodigo.trim() || (editing?.codigo || generateNextClientCode(state.c));
    const codeValidation = validateCustomClientCode(rawCodeInput, state.c, editing?.id);
    if (!codeValidation.valid) {
      onNotify(codeValidation.message || 'Código do cliente inválido.');
      return;
    }
    const resolvedCode = codeValidation.normalized;

    if (editing) {
      onUpdateState(
        (prev) => ({
          ...prev,
          c: prev.c.map((c) =>
            c.id === editing.id
              ? {
                  ...c,
                  codigo: resolvedCode,
                  nome,
                  doc: fDoc.trim(),
                  regime: fRegime,
                  cnae: fCnae.trim() || undefined,
                  porte: fPorte,
                  atividadeEconomica: fAtividade,
                  enquadramentoContabil: fEnquadramentoContabil,
                  regimeReconhecimento: fReconhecimento,
                  periodicidadeApuracao: fPeriodicidade,
                  naturezaJuridica: fNaturezaJuridica.trim() || undefined,
                  inscricaoEstadual: fInscricaoEstadual.trim() || undefined,
                  inscricaoMunicipal: fInscricaoMunicipal.trim() || undefined,
                  responsavelContabil: fResponsavelContabil.trim() || undefined,
                  usaEstoque: fUsaEstoque,
                  possuiFolha: fPossuiFolha,
                  tel: fTel.trim(),
                  email: fEmail.trim(),
                  end: formattedEnd,
                  enderecoDetalhado: hasAddr ? normAddr : undefined,
                  obs: fObs.trim(),
                  assinaturaManualUrl: fAssinaturaManualUrl || undefined,
                  assinaturaManualNome: fAssinaturaManualNome.trim() || undefined,
                  st: fStatus,
                  atualizadoPor: actorName,
                  atualizadoEm: today,
                }
              : c,
          ),
        }),
        `Editou cliente ${nome} (${resolvedCode})`,
      );
      onNotify(`Cliente ${resolvedCode} atualizado com sucesso.`, true);
    } else {
      const novo: Client = {
        id: uid(),
        codigo: resolvedCode,
        nome,
        doc: fDoc.trim(),
        regime: fRegime,
        cnae: fCnae.trim() || undefined,
        porte: fPorte,
        atividadeEconomica: fAtividade,
        enquadramentoContabil: fEnquadramentoContabil,
        regimeReconhecimento: fReconhecimento,
        periodicidadeApuracao: fPeriodicidade,
        naturezaJuridica: fNaturezaJuridica.trim() || undefined,
        inscricaoEstadual: fInscricaoEstadual.trim() || undefined,
        inscricaoMunicipal: fInscricaoMunicipal.trim() || undefined,
        responsavelContabil: fResponsavelContabil.trim() || undefined,
        usaEstoque: fUsaEstoque,
        possuiFolha: fPossuiFolha,
        tel: fTel.trim(),
        email: fEmail.trim(),
        end: formattedEnd,
        enderecoDetalhado: hasAddr ? normAddr : undefined,
        obs: fObs.trim(),
        assinaturaManualUrl: fAssinaturaManualUrl || undefined,
        assinaturaManualNome: fAssinaturaManualNome.trim() || undefined,
        st: fStatus,
        origemCadastro: 'escritorio',
        cadastradoPor: actorName,
        atualizadoPor: actorName,
        atualizadoEm: today,
        conferenciaCadastro: 'conferido',
        pt: { on: true, p: { ...state.config.padrao } },
      };

      const onboardingPlan = fContractPlanId
        ? state.pl.find((p) => p.id === fContractPlanId) || null
        : null;
      const onboardingVal = Number(fContractValor);
      if (onboardingPlan && (!Number.isFinite(onboardingVal) || onboardingVal <= 0)) {
        onNotify('Informe um valor mensal válido para o plano selecionado.');
        return;
      }

      let generatedContractCode: string | null = null;
      onUpdateState(
        (prev) => {
          const codeCheck = validateCustomClientCode(resolvedCode, prev.c);
          const safeCode = codeCheck.valid ? codeCheck.normalized : generateNextClientCode(prev.c);
          const clientToInsert: Client = { ...novo, codigo: safeCode };

          let nextContracts = prev.m;
          let nextLedger = prev.l;
          if (onboardingPlan && Number.isFinite(onboardingVal) && onboardingVal > 0) {
            const matchedTier = onboardingPlan.precos.find(
              (t) => Math.abs(t.valor - onboardingVal) < 0.01,
            )?.r;
            const autoCreated = createAutomaticClientContract({
              client: clientToInsert,
              plan: onboardingPlan,
              existingContracts: prev.m,
              provider: prev.config.prest,
              valorMensal: onboardingVal,
              faixaLabel: matchedTier,
              diaVencimento: Math.max(1, Math.min(31, Math.round(Number(fContractDia) || 10))),
              formaPagamento: fContractForma || PAYMENT_METHODS[0],
              reajusteIndice: fContractIndice || onboardingPlan.reajusteIndice || 'IPCA',
              dataContratacao: today,
              inicioVigencia: fContractInicio || today,
              prazoMeses: Number(fContractPrazo) > 0 ? Math.round(Number(fContractPrazo)) : undefined,
              fimVigencia: fContractFim.trim() || undefined,
              gerarParcelas: fContractGenParcels,
              status: 'ativo',
              observacoes: fContractObs.trim() || undefined,
              responsavel: actorName,
            });
            generatedContractCode = autoCreated.contract.codigo || null;
            nextContracts = [...prev.m, autoCreated.contract];
            nextLedger = [...prev.l, ...autoCreated.installments];
          }

          return {
            ...prev,
            c: [...prev.c, clientToInsert],
            m: nextContracts,
            l: nextLedger,
          };
        },
        onboardingPlan
          ? `Cadastrou cliente ${nome} (${resolvedCode}) com plano "${onboardingPlan.nome}" e contrato automático`
          : `Cadastrou cliente ${nome} (${resolvedCode} · ${TAX_REGIME_SHORT_LABELS[fRegime]})`,
      );

      if (onboardingPlan) {
        setInspectClientId(novo.id);
        setInspectClientTab('planos_contratos');
        onNotify(
          `Cliente ${resolvedCode} cadastrado com plano "${onboardingPlan.nome}" e contrato ${generatedContractCode || ''} gerado automaticamente.`,
          true,
        );
      } else {
        onNotify(`Cliente ${resolvedCode} cadastrado com sucesso.`, true);
      }
    }
    setClientModal({ open: false });
  };

  const handleDeleteClient = (client: Client) => {
    if (isSelfOfficeClient(client)) {
      onNotify('O cadastro do próprio escritório é mantido para escrituração contábil interna e não pode ser excluído.');
      return;
    }
    const info = getClientInfo(client, state.l, today);
    const hasContracts = state.m.some((m) => m.cli === client.id);
    if (info.openEntries.length > 0 || hasContracts) {
      onNotify('Este cliente possui cobranças em aberto ou contratos ativos. Encerre-os antes de excluir.');
      return;
    }
    setDeleteTarget({
      label: `Tem certeza que deseja excluir o cliente "${client.nome}"?`,
      onConfirm: () => {
        onUpdateState(
          (prev) => ({
            ...prev,
            c: prev.c.filter((c) => c.id !== client.id),
          }),
          `Excluiu cliente ${client.nome}`,
        );
        setDeleteTarget(null);
        onNotify('Cliente excluído.', true);
      },
    });
  };

  const openPermDialog = (client: Client) => {
    const info = getClientInfo(client, state.l, today);
    setPermClient(client);
    setPermModalTab('permissoes');
    setPActive(
      client.st === 'inativo'
        ? 'inativo'
        : client.st === 'em_implantacao'
          ? 'em_implantacao'
          : 'ativo',
    );
    setPPortalOn(client.pt ? Boolean(client.pt.on) : true);
    setPFlags({ ...info.permissions });
    setPGranular(resolveClientGranularPermissions(client, state.config.padrao));
  };

  const handleSavePermissions = (e: FormEvent) => {
    e.preventDefault();
    if (!permClient) return;
    const syncedLegacy = syncLegacyFromGranular(pGranular, pFlags);
    const updatedGranular: ClientGranularPermissions = {
      ...pGranular,
      updatedBy: actorName,
      updatedAt: today,
    };
    const targetClientId = permClient.id;
    const targetClientName = permClient.nome;
    onUpdateState(
      (prev) => ({
        ...prev,
        c: prev.c.map((c) =>
          c.id === targetClientId
            ? {
                ...c,
                st: pActive,
                atualizadoPor: actorName,
                atualizadoEm: today,
                pt: {
                  on: pPortalOn,
                  token: pPortalOn ? ensurePortalToken(c.pt?.token) : c.pt?.token,
                  p: { ...syncedLegacy },
                  granular: updatedGranular,
                },
              }
            : c,
        ),
      }),
      `Atualizou permissões granulares do portal de ${targetClientName}`,
    );

    // Sync policy with server-side governance API for backend enforcement & audit trail
    void fetch(`/api/governance/permissions/${encodeURIComponent(targetClientId)}`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'XMLHttpRequest',
      },
      body: JSON.stringify({
        clientName: targetClientName,
        portalEnabled: pPortalOn,
        status: pActive,
        granular: updatedGranular,
        actorName,
      }),
    }).catch(() => {
      // Offline / local preview fallback already persisted in AppState
    });

    setPermClient(null);
    onNotify('Permissões e matriz de acessos atualizadas.', true);
  };

  const openReviewModal = (req: PortalRequest) => {
    const masterCheck = canActorApproveExternalUser({
      actorRole: currentUserRole,
      isOriginalMaster,
      simulatedRole,
    });
    if (!masterCheck.allowed) {
      onNotify(masterCheck.error || 'Somente o Auditor Master pode liberar usuários externos.');
      return;
    }
    setReviewReq(req);
    setRStatus(
      req.status === 'aprovado'
        ? 'aprovado'
        : req.status === 'indeferido' || req.status === 'bloqueado'
          ? 'bloqueado'
          : 'pendente',
    );
    setRClientId(req.cli || req.empresaOrigemLinkId || '__new__');
    setRPerms({ ...DEFAULT_PERMISSIONS, ...req.perm });
  };

  const handleSaveReview = async (e: FormEvent) => {
    e.preventDefault();
    if (!reviewReq) return;

    const masterCheck = canActorApproveExternalUser({
      actorRole: currentUserRole,
      isOriginalMaster,
      simulatedRole,
    });
    if (!masterCheck.allowed) {
      onNotify(masterCheck.error || 'Somente o Auditor Master pode liberar usuários externos.');
      return;
    }

    if (rStatus === 'bloqueado') {
      const blocked = blockExternalUserRequest({
        actorRole: currentUserRole,
        isOriginalMaster,
        simulatedRole,
        masterName: actorName,
        request: reviewReq,
        team: state.team,
        authUsers,
        portalRequests: state.portalRequests,
      });
      if (!blocked.ok) {
        onNotify(blocked.error);
        return;
      }
      onSyncAuthUsers?.(() => blocked.nextAuthUsers);
      onUpdateState(
        (prev) => ({
          ...prev,
          team: blocked.nextTeam,
          portalRequests: blocked.nextPortalRequests,
        }),
        `Bloqueou acesso externo de ${reviewReq.nome} (${reviewReq.empresa})`,
      );
      setReviewReq(null);
      onNotify('Solicitação bloqueada pelo Auditor Master.', true);
      return;
    }

    const linkedExisting =
      rClientId && rClientId !== '__new__' ? state.c.find((c) => c.id === rClientId) : undefined;
    const willCreateNew = rStatus === 'aprovado' && (!rClientId || rClientId === '__new__');
    const resolvedClientId = willCreateNew ? uid() : rClientId;
    const resolvedToken =
      rStatus === 'aprovado'
        ? ensurePortalToken(reviewReq.portalToken || linkedExisting?.pt?.token)
        : reviewReq.portalToken || linkedExisting?.pt?.token;

    if (rStatus === 'aprovado') {
      let clientsForApproval = [...state.c];
      if (willCreateNew) {
        const reqFormattedEnd =
          reviewReq.endereco ||
          (reviewReq.enderecoDetalhado
            ? formatStructuredAddress(reviewReq.enderecoDetalhado)
            : '');
        const newCli: Client = {
          id: resolvedClientId,
          codigo: generateNextClientCode(clientsForApproval),
          nome: reviewReq.empresa || reviewReq.nome,
          doc: reviewReq.empresaDoc || reviewReq.doc,
          tel: reviewReq.tel,
          email: reviewReq.email,
          ...(reqFormattedEnd ? { end: reqFormattedEnd } : {}),
          ...(reviewReq.enderecoDetalhado
            ? { enderecoDetalhado: { ...reviewReq.enderecoDetalhado } }
            : {}),
          obs: `Cadastrado via solicitação de portal por ${reviewReq.nome}`,
          st: 'ativo',
          pt: { on: true, token: resolvedToken, p: { ...rPerms } },
        };
        clientsForApproval = [...clientsForApproval, newCli];
      }

      const salt = uid() + uid();
      const h = await hashPassword('123456', salt);
      const fallbackCredentials = {
        salt,
        h,
        mustChangePassword: true,
        firstAccessPending: true,
      };

      const approval = approveExternalUserRequest({
        actorRole: currentUserRole,
        isOriginalMaster,
        simulatedRole,
        masterName: actorName,
        request: reviewReq,
        targetCompanyId: resolvedClientId,
        assignedRole: reviewReq.papelSugerido || 'basico',
        portalPermissions: { ...rPerms },
        fallbackCredentials,
        clients: clientsForApproval,
        team: state.team,
        authUsers,
        portalRequests: state.portalRequests,
      });

      if (!approval.ok) {
        onNotify(approval.error);
        return;
      }

      onSyncAuthUsers?.(() => approval.nextAuthUsers);
      onUpdateState(
        (prev) => ({
          ...prev,
          c: approval.nextClients,
          team: approval.nextTeam,
          portalRequests: approval.nextPortalRequests,
        }),
        `Liberou usuário externo ${approval.member.nome} (${approval.member.user}) vinculado à empresa ${approval.company.nome}`,
      );

      const url = buildClientPortalLink(
        window.location.origin,
        approval.company.id,
        approval.company.pt?.token || resolvedToken,
      );
      setSharedPortalModal({
        clientId: approval.company.id,
        clientName: approval.company.nome,
        clientTel: approval.company.tel || reviewReq.tel,
        clientEmail: approval.company.email || reviewReq.email,
        url,
        inviteMsg: buildPortalInviteMessage(
          approval.company.nome,
          url,
          state.config.prest.nome,
        ),
      });
      setReviewReq(null);
      onNotify(
        `Usuário externo ${approval.member.nome} liberado e vinculado à empresa ${approval.company.nome}. No primeiro acesso, será exigida confirmação por SMS ou e-mail e criação de nova senha pessoal.`,
        true,
      );
      return;
    }

    onUpdateState((prev) => ({
      ...prev,
      portalRequests: prev.portalRequests.map((r) =>
        r.id === reviewReq.id
          ? {
              ...r,
              status: rStatus,
              cli: resolvedClientId === '__new__' ? undefined : resolvedClientId,
              perm: { ...rPerms },
              portalToken: resolvedToken,
              por: actorName,
              em: today,
            }
          : r,
      ),
    }), `Atualizou solicitação de portal (${reviewReq.empresa || reviewReq.nome}) → ${rStatus}`);

    setReviewReq(null);
    onNotify('Solicitação atualizada.', true);
  };

  const handleCreateRequest = (e: FormEvent) => {
    e.preventDefault();
    if (!nrNome.trim() || !nrEmpresa.trim()) {
      onNotify('Informe nome do responsável e empresa.');
      return;
    }
    const normNrAddr = hasStructuredAddressData(nrAddress)
      ? normalizeStructuredAddress(nrAddress)
      : undefined;
    const req: PortalRequest = {
      id: uid(),
      nome: nrNome.trim(),
      doc: nrDoc.trim(),
      tel: nrTel.trim(),
      email: nrEmail.trim(),
      empresa: nrEmpresa.trim(),
      empresaDoc: nrEmpresaDoc.trim(),
      ...(normNrAddr
        ? {
            endereco: formatStructuredAddress(normNrAddr) || undefined,
            enderecoDetalhado: normNrAddr,
          }
        : {}),
      criado: today,
      status: 'pendente',
      perm: { ...state.config.padrao },
      portalToken: ensurePortalToken(),
    };
    onUpdateState(
      (prev) => ({
        ...prev,
        portalRequests: [req, ...prev.portalRequests],
      }),
      `Registrou solicitação de acesso para ${req.empresa}`,
    );
    setNewReqModalOpen(false);
    setNrNome('');
    setNrDoc('');
    setNrTel('');
    setNrEmail('');
    setNrEmpresa('');
    setNrEmpresaDoc('');
    setNrAddress(createEmptyAddress());
    onNotify('Solicitação registrada como pendente.', true);
  };

  const handleDeleteRequest = (req: PortalRequest) => {
    setDeleteTarget({
      label: `Tem certeza que deseja excluir a solicitação de acesso de "${req.empresa}" (${req.nome})?`,
      onConfirm: () => {
        onUpdateState(
          (prev) => ({
            ...prev,
            portalRequests: prev.portalRequests.filter((item) => item.id !== req.id),
          }),
          `Excluiu solicitação de acesso ao portal (${req.empresa} — ${req.nome})`,
        );
        setDeleteTarget(null);
        onNotify('Solicitação de acesso excluída.', true);
      },
    });
  };

  const handleArchiveUpload = (up: ClientUploadItem) => {
    const newDocId = uid();
    onUpdateState(
      (prev) => ({
        ...prev,
        d: [
          ...prev.d,
          {
            id: newDocId,
            cli: up.cli,
            nome: up.n,
            aid: up.aid,
            url: up.u,
            tam: up.t,
            cat: 'doc',
            tp: up.tp || 'outros',
            dir: 'r',
            data: up.dt,
            vis: true,
            driveFileId: up.driveFileId,
            driveWebViewLink: up.driveWebViewLink,
          },
        ],
        clientUploads: prev.clientUploads.filter((item) => item.id !== up.id),
      }),
      `Arquivou envio do cliente (${up.n}) nos documentos`,
    );
    onNotify('Arquivo movido para Documentos do cliente.', true);

    if (onSyncFileToClientDrive && !up.driveFileId) {
      void (async () => {
        try {
          const url = await resolveStoredBlobUrl(up.aid, up.u);
          if (!url) return;
          const res = await fetch(url);
          if (!res.ok) return;
          const blob = await res.blob();
          await onSyncFileToClientDrive({
            clientId: up.cli,
            filename: up.n,
            blob,
            description: 'Documento arquivado da caixa do cliente',
            onSynced: (driveFile) => {
              onUpdateState((prev) => ({
                ...prev,
                d: prev.d.map((doc) =>
                  doc.id === newDocId
                    ? { ...doc, driveFileId: driveFile.id, driveWebViewLink: driveFile.webViewLink }
                    : doc,
                ),
              }));
            },
          });
        } catch {
          // Local archive already succeeded
        }
      })();
    }
  };

  const handleDeleteUpload = (up: ClientUploadItem) => {
    setDeleteTarget({
      label: `Deseja excluir o arquivo "${up.n}" enviado pelo cliente?`,
      onConfirm: async () => {
        await deleteStoredBlob(up.aid);
        onUpdateState(
          (prev) => ({
            ...prev,
            clientUploads: prev.clientUploads.filter((item) => item.id !== up.id),
          }),
          `Removeu envio do cliente (${up.n})`,
        );
        setDeleteTarget(null);
        onNotify('Envio removido.', true);
      },
    });
  };

  const handleDownloadUpload = async (up: ClientUploadItem) => {
    try {
      const result = await downloadDocumentWithRecovery(state, {
        name: up.n,
        url: up.u,
        aid: up.aid,
        docId: up.id,
        driveWebViewLink: up.driveWebViewLink,
      });
      if (result.recovered) {
        onNotify(`Arquivo "${result.effectiveName}" restaurado e baixado com sucesso.`, true);
      }
    } catch {
      onNotify('Não foi possível baixar o arquivo.');
    }
  };

  // Portfolio summary KPIs (external clients vs. APEX self-office clearly accounted)
  const scopedClients = activeClientId
    ? state.c.filter((c) => c.id === activeClientId)
    : state.c;
  const scopedClientInfos = scopedClients.map((c) => ({
    client: c,
    info: getClientInfo(c, state.l, today),
    kind: detectDocumentKind(c.doc, 'cnpj'),
  }));
  const externalClientInfos = scopedClientInfos.filter((item) => !isSelfOfficeClient(item.client));
  const hasSelfOfficeInScope = scopedClientInfos.some((item) => isSelfOfficeClient(item.client));
  const kpiTotal = externalClientInfos.length;
  const kpiPj = externalClientInfos.filter((item) => item.kind === 'cnpj').length;
  const kpiPf = externalClientInfos.filter((item) => item.kind === 'cpf').length;
  const kpiAtivos = externalClientInfos.filter((item) => item.info.ativo).length;
  const kpiEmDia = externalClientInfos.filter((item) => item.info.sit === 'dia').length;
  const kpiEmAtraso = externalClientInfos.filter((item) => item.info.sit === 'atraso').length;
  const kpiTotalAberto = externalClientInfos.reduce((sum, item) => sum + item.info.aberto, 0);
  const kpiPortalLiberado = externalClientInfos.filter((item) => item.info.acesso).length;
  const kpiReqPendentes = state.portalRequests.filter((r) => r.status === 'pendente').length;
  const activeContracts = state.m.filter((m) => {
    if (!isContractActiveForMrr(m, today)) return false;
    if (activeClientId && m.cli !== activeClientId) return false;
    const owner = state.c.find((c) => c.id === m.cli);
    if (owner && isSelfOfficeClient(owner)) return false;
    return true;
  });
  const kpiMrr = activeContracts.reduce((sum, m) => sum + (Number(m.valor) || 0), 0);

  // Filtered clients for Clientes tab (decoupled pure logic)
  const quickCounts = computeClientQuickCounts(scopedClientInfos);
  const activeQuickPreset = detectActiveQuickPreset(filters);
  const activeFilterCount = countActiveClientFilters(filters);
  const filteredClients = filterAndSortClients(scopedClientInfos, state.m, filters);

  // Filtered portal requests
  const reqQLower = reqSearch.trim().toLowerCase();
  const filteredRequests = state.portalRequests.filter((r) => {
    if (activeClientId && r.cli !== activeClientId) return false;
    if (reqStatusFilter && r.status !== reqStatusFilter) return false;
    if (reqQLower) {
      const hay = `${r.nome} ${r.empresa} ${r.doc} ${r.empresaDoc || ''} ${r.email}`.toLowerCase();
      if (!hay.includes(reqQLower)) return false;
    }
    return true;
  });

  const clearClientFilters = () => {
    setFilters((prev) => ({ ...DEFAULT_CLIENT_FILTERS, sortBy: prev.sortBy }));
  };

  return (
    <div className="space-y-4">
      {canManagePortal && (
        <div className="inline-flex rounded-xl bg-[#F1F3F9] dark:bg-[#17263F] p-1 border border-[#E0E4EC] dark:border-[#22314D]">
          {(
            [
              ['clientes', 'Clientes'],
              [
                'acessos',
                `Acessos ao Portal${kpiReqPendentes > 0 ? ` (${kpiReqPendentes})` : ''}`,
              ],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              data-testid={`clients-subtab-${id}`}
              onClick={() => {
                setSubTab(id);
                if (id !== 'clientes') setInspectClientId(null);
              }}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer whitespace-nowrap ${
                activeSubTab === id
                  ? 'bg-white dark:bg-[#111F36] text-[#0B1F40] dark:text-[#F1F3F8] shadow-xs'
                  : 'text-[#4B5A73] dark:text-[#B3BFD3] hover:text-[#0B1F40] dark:hover:text-[#F1F3F8]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      )}

      {activeSubTab === 'clientes' && (() => {
        const inspectedClient = inspectClientId
          ? state.c.find((c) => c.id === inspectClientId) || null
          : null;
        if (inspectedClient) {
          const inspectedInfo = getClientInfo(inspectedClient, state.l, today);
          return (
            <div data-testid="client-detail-workspace" className="space-y-4">
              {/* Client Detail Breadcrumb & Executive Strip */}
              <section className="rounded-2xl border border-[#D8E1EE] dark:border-[#1B3050] bg-white dark:bg-[#0D1B33] p-4 sm:p-5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <button
                      type="button"
                      data-testid="client-detail-back-btn"
                      onClick={() => setInspectClientId(null)}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-[#DCE5F2] dark:border-[#223859] bg-[#F4F7FC] dark:bg-[#091529] px-3 py-1.5 text-xs font-bold text-[#0B1F40] dark:text-[#F1F5FB] hover:border-[#0D9488] cursor-pointer whitespace-nowrap"
                    >
                      <ArrowLeft className="h-3.5 w-3.5" />
                      Voltar para Clientes
                    </button>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-x-2 text-xs text-[#4B5A73] dark:text-[#9DB2CE]">
                        <span className="font-mono-num font-extrabold text-[#0F766E] dark:text-[#5EEAD4]">
                          {inspectedClient.codigo || 'CLI'}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>{TAX_REGIME_SHORT_LABELS[inspectedClient.regime || 'simples_nacional']}</span>
                        {inspectedClient.doc && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono-num">{formatCpfOrCnpj(inspectedClient.doc)}</span>
                          </>
                        )}
                      </div>
                      <h2 className="font-display text-lg font-extrabold text-[#0B1F40] dark:text-[#F1F5FB] truncate">
                        {inspectedClient.nome}
                      </h2>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => openClientDialog(inspectedClient)}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-[#DCE5F2] dark:border-[#223859] px-3 py-1.5 text-xs font-bold text-[#0B1F40] dark:text-[#F1F5FB] hover:border-[#0D9488] cursor-pointer whitespace-nowrap"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                      Editar
                    </button>
                    {canManagePortal && (
                      <button
                        type="button"
                        onClick={() => openPermDialog(inspectedClient)}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-[#DCE5F2] dark:border-[#223859] px-3 py-1.5 text-xs font-bold text-[#0B1F40] dark:text-[#F1F5FB] hover:border-[#0D9488] cursor-pointer whitespace-nowrap"
                      >
                        <ShieldCheck className="h-3.5 w-3.5 text-[#0E7A4F] dark:text-[#34D399]" />
                        Permissões
                      </button>
                    )}
                    {inspectedInfo.acesso && (
                      <button
                        type="button"
                        data-testid="client-detail-simulate-portal-btn"
                        onClick={() => onOpenClientSimulator(inspectedClient.id)}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-[#0F766E] text-white px-3 py-1.5 text-xs font-bold hover:brightness-110 cursor-pointer whitespace-nowrap"
                      >
                        <ExternalLink className="h-3.5 w-3.5" />
                        Ver no Portal
                      </button>
                    )}
                  </div>
                </div>

                {/* Individual Client Tabs: Painel -> Planos e Contratos -> Dados Cadastrais */}
                <div
                  role="tablist"
                  aria-label="Guias do cadastro do cliente"
                  className="pt-3 border-t border-[#E3EAF4] dark:border-[#1B3050] flex flex-wrap gap-1.5"
                >
                  <button
                    type="button"
                    role="tab"
                    data-testid="client-detail-tab-painel"
                    aria-selected={inspectClientTab === 'painel'}
                    onClick={() => setInspectClientTab('painel')}
                    className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-extrabold transition cursor-pointer whitespace-nowrap ${
                      inspectClientTab === 'painel'
                        ? 'bg-[#0B1F40] dark:bg-[#D4A437] text-white dark:text-[#1A1305]'
                        : 'bg-[#F1F3F9] dark:bg-[#132440] text-[#4B5A73] dark:text-[#9DB2CE] hover:text-[#0B1F40] dark:hover:text-white'
                    }`}
                  >
                    <LayoutDashboard className="h-3.5 w-3.5" />
                    Painel do Cliente
                  </button>
                  <button
                    type="button"
                    role="tab"
                    data-testid="client-detail-tab-planos"
                    aria-selected={inspectClientTab === 'planos_contratos'}
                    onClick={() => setInspectClientTab('planos_contratos')}
                    className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-extrabold transition cursor-pointer whitespace-nowrap ${
                      inspectClientTab === 'planos_contratos'
                        ? 'bg-[#0B1F40] dark:bg-[#D4A437] text-white dark:text-[#1A1305]'
                        : 'bg-[#F1F3F9] dark:bg-[#132440] text-[#4B5A73] dark:text-[#9DB2CE] hover:text-[#0B1F40] dark:hover:text-white'
                    }`}
                  >
                    <FileSignature className="h-3.5 w-3.5" />
                    Planos e Contratos
                  </button>
                  <button
                    type="button"
                    role="tab"
                    data-testid="client-detail-tab-cadastro"
                    aria-selected={inspectClientTab === 'cadastro'}
                    onClick={() => setInspectClientTab('cadastro')}
                    className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-extrabold transition cursor-pointer whitespace-nowrap ${
                      inspectClientTab === 'cadastro'
                        ? 'bg-[#0B1F40] dark:bg-[#D4A437] text-white dark:text-[#1A1305]'
                        : 'bg-[#F1F3F9] dark:bg-[#132440] text-[#4B5A73] dark:text-[#9DB2CE] hover:text-[#0B1F40] dark:hover:text-white'
                    }`}
                  >
                    <Building2 className="h-3.5 w-3.5" />
                    Dados Cadastrais
                  </button>
                </div>
              </section>

              {inspectClientTab === 'painel' ? (
                <IndividualClientDashboardPanel
                  client={inspectedClient}
                  state={state}
                  today={today}
                  onOpenPlansTab={() => setInspectClientTab('planos_contratos')}
                  onNavigateAccounting={onNavigateAccounting}
                  onNavigateFiscal={onNavigateFiscal}
                  onNavigateHr={onNavigateHr}
                  onNavigateFinanceReceivables={
                    onNavigateFinance ? () => onNavigateFinance('receber') : undefined
                  }
                  onGoToClientArea={onGoToClientArea}
                  onOpenClientSimulator={onOpenClientSimulator}
                />
              ) : inspectClientTab === 'planos_contratos' ? (
                <ClientPlansAndContractsPanel
                  client={inspectedClient}
                  state={state}
                  mode="admin"
                  actorName={actorName}
                  canDelete={canDelete}
                  onUpdateState={onUpdateState}
                  onPreviewFile={onPreviewFile}
                  onNotify={onNotify}
                  onNavigateFinanceReceivables={onSelectContractParcels}
                  onOpenClientContracts={(cid) => {
                    setInspectClientId(cid);
                    setInspectClientTab('planos_contratos');
                  }}
                />
              ) : (
                <section className="rounded-2xl border border-[#D8E1EE] dark:border-[#1B3050] bg-white dark:bg-[#0D1B33] p-5 space-y-5">
                  <div className="flex items-center justify-between gap-2 pb-3 border-b border-[#E3EAF4] dark:border-[#1B3050]">
                    <div>
                      <h3 className="font-display text-sm font-extrabold text-[#0B1F40] dark:text-[#F1F5FB]">
                        Ficha Cadastral, Fiscal e Contato
                      </h3>
                      <p className="text-xs text-[#4B5A73] dark:text-[#9DB2CE]">
                        Organização sequencial: Identificação · Enquadramento · Contato &amp; Endereço
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => openClientDialog(inspectedClient)}
                      className="text-xs font-bold text-[#0F766E] dark:text-[#5EEAD4] hover:underline cursor-pointer"
                    >
                      Editar informações
                    </button>
                  </div>

                  <div className="space-y-4">
                    <div>
                      <div className="text-xs font-extrabold text-[#0B1F40] dark:text-[#F1F5FB] mb-2">
                        Identificação da Empresa
                      </div>
                      <dl className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
                        <div>
                          <dt className="text-[11px] font-semibold text-[#4B5A73] dark:text-[#9DB2CE]">Razão Social / Nome</dt>
                          <dd className="mt-0.5 font-bold text-[#0B1F40] dark:text-[#F1F5FB]">{inspectedClient.nome}</dd>
                        </div>
                        <div>
                          <dt className="text-[11px] font-semibold text-[#4B5A73] dark:text-[#9DB2CE]">Código / Documento</dt>
                          <dd className="mt-0.5 font-mono-num font-bold text-[#0B1F40] dark:text-[#F1F5FB]">
                            {inspectedClient.codigo || '—'} · {inspectedClient.doc ? formatCpfOrCnpj(inspectedClient.doc) : '—'}
                          </dd>
                        </div>
                        <div>
                          <dt className="text-[11px] font-semibold text-[#4B5A73] dark:text-[#9DB2CE]">Responsável Técnico</dt>
                          <dd className="mt-0.5 text-[#0B1F40] dark:text-[#F1F5FB]">
                            {inspectedClient.responsavelContabil || state.config.prest.contador || '—'}
                          </dd>
                        </div>
                      </dl>
                    </div>

                    <div className="pt-3 border-t border-[#E3EAF4] dark:border-[#1B3050]">
                      <div className="text-xs font-extrabold text-[#0B1F40] dark:text-[#F1F5FB] mb-2">
                        Enquadramento Contábil e Tributário
                      </div>
                      <dl className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
                        <div>
                          <dt className="text-[11px] font-semibold text-[#4B5A73] dark:text-[#9DB2CE]">Regime Tributário</dt>
                          <dd className="mt-0.5 font-bold text-[#0B1F40] dark:text-[#F1F5FB]">
                            {TAX_REGIME_LABELS[inspectedClient.regime || 'simples_nacional']}
                          </dd>
                        </div>
                        <div>
                          <dt className="text-[11px] font-semibold text-[#4B5A73] dark:text-[#9DB2CE]">CNAE Principal</dt>
                          <dd className="mt-0.5 font-mono-num font-bold text-[#0B1F40] dark:text-[#F1F5FB]">
                            {inspectedClient.cnae ? formatCnae(inspectedClient.cnae) : '—'}
                          </dd>
                        </div>
                        <div>
                          <dt className="text-[11px] font-semibold text-[#4B5A73] dark:text-[#9DB2CE]">Situação Cadastral</dt>
                          <dd className="mt-0.5 font-bold text-[#0B1F40] dark:text-[#F1F5FB]">
                            {isSelfOfficeClient(inspectedClient)
                              ? 'Escritório Próprio (Ativo)'
                              : inspectedClient.st === 'em_implantacao'
                                ? 'Em implantação'
                                : inspectedClient.st === 'inativo'
                                  ? 'Inativo'
                                  : 'Ativo'}
                          </dd>
                        </div>
                      </dl>
                    </div>

                    <div className="pt-3 border-t border-[#E3EAF4] dark:border-[#1B3050]">
                      <div className="text-xs font-extrabold text-[#0B1F40] dark:text-[#F1F5FB] mb-2">
                        Contato e Endereço
                      </div>
                      <dl className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
                        <div>
                          <dt className="text-[11px] font-semibold text-[#4B5A73] dark:text-[#9DB2CE]">Telefone</dt>
                          <dd className="mt-0.5 font-mono-num text-[#0B1F40] dark:text-[#F1F5FB]">
                            {inspectedClient.tel || '—'}
                          </dd>
                        </div>
                        <div>
                          <dt className="text-[11px] font-semibold text-[#4B5A73] dark:text-[#9DB2CE]">E-mail</dt>
                          <dd className="mt-0.5 text-[#0B1F40] dark:text-[#F1F5FB]">
                            {inspectedClient.email || '—'}
                          </dd>
                        </div>
                        <div>
                          <dt className="text-[11px] font-semibold text-[#4B5A73] dark:text-[#9DB2CE]">Endereço</dt>
                          <dd className="mt-0.5 text-[#0B1F40] dark:text-[#F1F5FB]">{inspectedClient.end || '—'}</dd>
                        </div>
                      </dl>
                    </div>
                  </div>
                </section>
              )}
            </div>
          );
        }

        return (
        <div className="space-y-4">
          {/* Compact Single-Elevation Portfolio Summary Strip */}
          <div className="rounded-xl border border-[#E0E4EC] dark:border-[#1E354D] bg-white dark:bg-[#0E1E32] grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-[#E8EDF5] dark:divide-[#1B304D]">
            <div className="px-3 py-3 sm:px-4 sm:py-3.5 min-w-0 border-r lg:border-r-0 border-[#E8EDF5] dark:border-[#1B304D]">
              <div className="text-[10.5px] sm:text-[11px] font-bold uppercase tracking-wider text-[#4B5A73] dark:text-[#94A3B8] truncate">
                Clientes
              </div>
              <div className="mt-1 text-lg sm:text-2xl font-extrabold font-mono-num tabular-nums text-[#0B1F40] dark:text-[#F1F5F9] truncate">
                {kpiTotal}
              </div>
              <div className="mt-0.5 text-[11px] sm:text-xs text-[#4B5A73] dark:text-[#94A3B8] truncate">
                {kpiPj} PJ · {kpiPf} PF · {kpiAtivos} ativo(s)
                {hasSelfOfficeInScope ? ' · + APEX' : ''}
              </div>
            </div>

            <div className="px-3 py-3 sm:px-4 sm:py-3.5 min-w-0">
              <div className="text-[10.5px] sm:text-[11px] font-bold uppercase tracking-wider text-[#4B5A73] dark:text-[#94A3B8] truncate">
                Honorários (MRR)
              </div>
              <div className="mt-1 text-lg sm:text-2xl font-extrabold font-mono-num tabular-nums text-[#0E7A4F] dark:text-[#34D399] truncate">
                {brl(kpiMrr)}
              </div>
              <div className="mt-0.5 text-[11px] sm:text-xs text-[#4B5A73] dark:text-[#94A3B8] truncate">
                {activeContracts.length} contrato(s) ativo(s)
              </div>
            </div>

            <div className="px-3 py-3 sm:px-4 sm:py-3.5 min-w-0 border-r lg:border-r-0 border-[#E8EDF5] dark:border-[#1B304D]">
              <div className="text-[10.5px] sm:text-[11px] font-bold uppercase tracking-wider text-[#4B5A73] dark:text-[#94A3B8] truncate">
                Em aberto
              </div>
              <div className="mt-1 text-lg sm:text-2xl font-extrabold font-mono-num tabular-nums text-[#0B1F40] dark:text-[#F1F5F9] truncate">
                {brl(kpiTotalAberto)}
              </div>
              <div className="mt-0.5 text-[11px] sm:text-xs text-[#4B5A73] dark:text-[#94A3B8] truncate">
                <span className="font-semibold text-[#0E7A4F] dark:text-[#34D399]">{kpiEmDia} em dia</span> ·{' '}
                <span className={kpiEmAtraso > 0 ? 'font-semibold text-[#B03A2E] dark:text-[#F07B6E]' : ''}>
                  {kpiEmAtraso} em atraso
                </span>
              </div>
            </div>

            <div className="px-3 py-3 sm:px-4 sm:py-3.5 min-w-0">
              <div className="text-[10.5px] sm:text-[11px] font-bold uppercase tracking-wider text-[#4B5A73] dark:text-[#94A3B8] truncate">
                Portal ativo
              </div>
              <div className="mt-1 text-lg sm:text-2xl font-extrabold font-mono-num tabular-nums text-[#0B1F40] dark:text-[#F1F5F9] truncate">
                {kpiPortalLiberado}/{kpiTotal}
              </div>
              <div className="mt-0.5 text-[11px] sm:text-xs text-[#4B5A73] dark:text-[#94A3B8] truncate">
                {kpiReqPendentes > 0 && canManagePortal ? (
                  <button
                    type="button"
                    onClick={() => setSubTab('acessos')}
                    className="font-semibold text-[#8C6A12] dark:text-[#D4A437] hover:underline cursor-pointer"
                  >
                    {kpiReqPendentes} solicitação(ões) pendente(s)
                  </button>
                ) : (
                  'Acessos sincronizados'
                )}
              </div>
            </div>
          </div>

          {/* Simplified Search, Status & Primary Action Toolbar */}
          <div className="rounded-xl border border-[#E0E4EC] dark:border-[#1E354D] bg-white dark:bg-[#0E1E32] p-3.5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[240px]">
                <div className="relative flex-1 min-w-[220px]">
                  <Search className="h-4 w-4 text-[#7D8B9F] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="search"
                    data-testid="clients-search-input"
                    aria-label="Buscar clientes"
                    placeholder="Buscar por nome, código, CNPJ/CPF ou cidade..."
                    value={filters.searchQ}
                    onChange={(e) => updateFilter('searchQ', e.target.value)}
                    className="w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] pl-9 pr-3 py-2 text-sm text-[#0B1F40] dark:text-[#F1F3F8]"
                  />
                </div>
                <select
                  aria-label="Filtrar por regime tributário"
                  value={filters.regimeFilter}
                  onChange={(e) => updateFilter('regimeFilter', e.target.value)}
                  className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm text-[#0B1F40] dark:text-[#F1F3F8]"
                >
                  <option value="">Todos os regimes</option>
                  {Object.entries(TAX_REGIME_SHORT_LABELS).map(([k, lbl]) => (
                    <option key={k} value={k}>
                      {lbl}
                    </option>
                  ))}
                </select>
                <select
                  aria-label="Ordenar clientes"
                  value={filters.sortBy}
                  onChange={(e) => updateFilter('sortBy', e.target.value as ClientSortKey)}
                  className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm text-[#0B1F40] dark:text-[#F1F3F8]"
                >
                  <option value="codigo">Ordenar: Código</option>
                  <option value="nome">Ordenar: Nome A–Z</option>
                  <option value="aberto">Ordenar: Maior em aberto</option>
                  <option value="atraso">Ordenar: Maior atraso</option>
                  <option value="venc">Ordenar: Próximo vencimento</option>
                </select>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  data-testid="clients-unified-report-btn"
                  onClick={() => setUnifiedReportOpen(true)}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-[#0284C7]/40 bg-[#F0F9FF] dark:bg-[#0284C7]/15 text-[#0369A1] dark:text-[#7DD3FC] px-3.5 py-2 text-xs font-bold hover:brightness-95 cursor-pointer whitespace-nowrap shrink-0"
                >
                  <FileText className="h-4 w-4" />
                  Relatório PDF
                </button>
                <button
                  type="button"
                  data-testid="clients-new-btn"
                  onClick={() => openClientDialog()}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-[#0B1F40] via-[#0F3558] to-[#0E7A4F] text-white px-4 py-2 text-sm font-bold hover:brightness-110 cursor-pointer whitespace-nowrap shrink-0 shadow-xs"
                >
                  <Plus className="h-4 w-4" />
                  Novo cliente
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2.5 border-t border-[#E8EDF5] dark:border-[#1B304D]">
              <div
                data-testid="clients-quick-filters"
                className="inline-flex flex-wrap items-center gap-1 rounded-lg bg-[#F1F5F9] dark:bg-[#0A1424] p-1 border border-[#E2E8F0] dark:border-[#1E354D]"
              >
                {(
                  [
                    ['todos', 'Todos', quickCounts.todos],
                    ['ativos', 'Ativos', quickCounts.ativos],
                    ['atraso', 'Em atraso', quickCounts.atraso],
                    ['portal', 'Portal ativo', quickCounts.portal],
                    ['inativos', 'Inativos', quickCounts.inativos],
                  ] as const
                ).map(([presetId, label, count]) => (
                  <button
                    key={presetId}
                    type="button"
                    onClick={() => applyQuickPreset(presetId)}
                    className={`px-2.5 py-1 rounded-md text-xs font-bold transition cursor-pointer whitespace-nowrap ${
                      activeQuickPreset === presetId
                        ? 'bg-white dark:bg-[#162742] text-[#0B1F40] dark:text-[#F1F5F9] shadow-xs'
                        : 'text-[#4B5A73] dark:text-[#94A3B8] hover:text-[#0B1F40] dark:hover:text-white'
                    }`}
                  >
                    {label}{' '}
                    <span className="font-mono-num tabular-nums opacity-75">({count})</span>
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-2 text-xs">
                <span
                  data-testid="clients-result-count"
                  className="font-mono-num tabular-nums text-[#4B5A73] dark:text-[#94A3B8]"
                >
                  <strong className="text-[#0B1F40] dark:text-[#F1F5F9]">{filteredClients.length}</strong> de{' '}
                  {scopedClientInfos.length} cliente(s)
                </span>
                {activeFilterCount > 0 && (
                  <button
                    type="button"
                    data-testid="clients-clear-filters-btn"
                    onClick={clearClientFilters}
                    className="inline-flex items-center gap-1 rounded-lg border border-[#CBD5E1] dark:border-[#243756] bg-white dark:bg-[#13233B] px-2.5 py-1 text-xs font-bold text-[#0B1F40] dark:text-[#E2E8F0] hover:border-[#0D9488] cursor-pointer whitespace-nowrap"
                  >
                    <X className="h-3.5 w-3.5" />
                    Limpar
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* Clean 5-Column Clients Directory */}
          <div
            data-testid="clients-table-scroll-container"
            className="rounded-xl border border-[#E0E4EC] dark:border-[#1E354D] bg-white dark:bg-[#0E1E32] overflow-x-auto xl:overflow-visible"
          >
            {filteredClients.length ? (
              <table className="w-full text-sm border-collapse">
                <thead>
                  <tr className="bg-[#F6F8FC] dark:bg-[#13263E] text-left text-[11px] font-bold uppercase tracking-wider text-[#4B5A73] dark:text-[#B3BFD3] border-b border-[#E0E4EC] dark:border-[#1E354D]">
                    <th className="px-4 py-3 min-w-[230px]">Cliente</th>
                    <th className="px-3 py-3 whitespace-nowrap">Plano e Contrato</th>
                    <th className="px-3 py-3 whitespace-nowrap">Contato</th>
                    <th className="px-3 py-3 whitespace-nowrap">Financeiro e Portal</th>
                    <th className="px-4 py-3 text-right whitespace-nowrap">Ações</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E8EDF5] dark:divide-[#1E354D]">
                  {filteredClients.map(({ client, info }) => {
                    const s = SIT_MAP[info.sit];
                    const formattedDoc = client.doc ? formatCpfOrCnpj(client.doc) : '';
                    const formattedTel = client.tel ? formatBrPhone(client.tel, 'auto') : '';
                    const primaryContract = getPrimaryClientContract(state.m, client.id, state.l, today);
                    const primaryPlanDisplay = primaryContract
                      ? resolveContractPlanDisplay(primaryContract, state.pl)
                      : null;
                    const primaryContractStatus = primaryContract
                      ? resolveContractEffectiveStatus(
                          primaryContract,
                          state.l.filter((l) => l.mid === primaryContract.id),
                          today,
                        )
                      : null;
                    const waUrl = buildWhatsAppUrl(
                      client.tel,
                      `Olá ${client.nome}, aqui é da ${state.config.prest.nome || 'APEX Contabilidade'}.`,
                    );
                    const isMenuOpen = openRowMenuClientId === client.id;
                    return (
                      <tr key={client.id} className="hover:bg-[#F8FAFD] dark:hover:bg-[#13263E]/60 transition-colors">
                        <td className="px-4 py-3 align-top">
                          <div className="flex flex-wrap items-baseline gap-x-2">
                            <button
                              type="button"
                              data-testid={`client-code-${client.id}`}
                              onClick={() =>
                                client.codigo && handleCopyText(client.codigo, `Código ${client.codigo}`)
                              }
                              title={`Copiar código ${client.codigo || 'CLI'}`}
                              className="font-mono-num tabular-nums text-xs font-extrabold text-[#0F766E] dark:text-[#5EEAD4] hover:underline cursor-pointer shrink-0"
                            >
                              {client.codigo || '—'}
                            </button>
                            <button
                              type="button"
                              data-testid={`client-open-dashboard-${client.id}`}
                              onClick={() => {
                                setInspectClientId(client.id);
                                setInspectClientTab('painel');
                              }}
                              className="font-bold text-[#0B1F40] dark:text-[#F1F3F8] text-left hover:text-[#0F766E] dark:hover:text-[#5EEAD4] hover:underline cursor-pointer"
                            >
                              {client.nome}
                            </button>
                            {client.st === 'em_implantacao' && (
                              <span className="text-[11px] font-semibold text-[#9A5B04] dark:text-[#FCD34D]">
                                · Em implantação
                              </span>
                            )}
                            {isSelfOfficeClient(client) && (
                              <span className="text-[11px] font-semibold text-[#0F766E] dark:text-[#5EEAD4]">
                                · Escritório Próprio
                              </span>
                            )}
                          </div>
                          <div className="mt-0.5 text-xs text-[#4B5A73] dark:text-[#9DB2CE] flex flex-wrap items-center gap-x-1.5">
                            {formattedDoc && <span className="font-mono-num">{formattedDoc}</span>}
                            {formattedDoc && <span aria-hidden="true">·</span>}
                            <span>{TAX_REGIME_SHORT_LABELS[client.regime || 'simples_nacional']}</span>
                          </div>
                        </td>

                        <td className="px-3 py-3 text-xs align-top">
                          {primaryContract && primaryPlanDisplay && primaryContractStatus ? (
                            <button
                              type="button"
                              data-testid={`client-plan-cell-${client.id}`}
                              onClick={() => {
                                setInspectClientId(client.id);
                                setInspectClientTab('planos_contratos');
                              }}
                              className="text-left group cursor-pointer"
                            >
                              <div className="font-bold text-[#0B1F40] dark:text-[#F1F5FB] group-hover:text-[#0F766E] dark:group-hover:text-[#5EEAD4] truncate max-w-[170px]">
                                {primaryPlanDisplay.planNome}
                              </div>
                              <div className="text-[11px] font-mono-num tabular-nums text-[#4B5A73] dark:text-[#9DB2CE] whitespace-nowrap">
                                {brl(primaryContract.valor)} · {CONTRACT_STATUS_META[primaryContractStatus].label}
                                {isSelfOfficeClient(client) ? ' · Interno' : ''}
                              </div>
                            </button>
                          ) : (
                            <button
                              type="button"
                              data-testid={`client-plan-cell-${client.id}`}
                              onClick={() => {
                                setInspectClientId(client.id);
                                setInspectClientTab('planos_contratos');
                              }}
                              className="text-left group cursor-pointer"
                            >
                              <div className="text-xs font-bold text-[#8C6A12] dark:text-[#E5BD59] group-hover:underline whitespace-nowrap">
                                + Vincular plano
                              </div>
                              {isSelfOfficeClient(client) && (
                                <div className="text-[11px] text-[#0F766E] dark:text-[#5EEAD4] whitespace-nowrap">
                                  Escritório próprio
                                </div>
                              )}
                            </button>
                          )}
                        </td>

                        <td className="px-3 py-3 text-xs text-[#4B5A73] dark:text-[#B3BFD3] align-top">
                          <div className="flex items-center gap-1.5 whitespace-nowrap">
                            <span className="font-mono-num">{formattedTel || '—'}</span>
                            {onOpenClientInCrm ? (
                              <button
                                type="button"
                                onClick={() => onOpenClientInCrm(client.id)}
                                title={`Atender ${client.nome} no CRM`}
                                aria-label={`Atender ${client.nome} no CRM`}
                                data-testid={`client-open-crm-${client.id}`}
                                className="inline-flex items-center text-[#0E7A4F] dark:text-[#34D399] hover:brightness-125 cursor-pointer"
                              >
                                <MessageCircle className="h-3.5 w-3.5" />
                              </button>
                            ) : waUrl ? (
                              <a
                                href={waUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                title={`Conversar no WhatsApp com ${client.nome}`}
                                aria-label={`WhatsApp de ${client.nome}`}
                                className="text-[#0E7A4F] dark:text-[#34D399] hover:brightness-125"
                              >
                                <MessageCircle className="h-3.5 w-3.5" />
                              </a>
                            ) : null}
                          </div>
                          <div className="truncate max-w-[165px]">{client.email || '—'}</div>
                        </td>

                        <td className="px-3 py-3 text-xs align-top whitespace-nowrap">
                          <div className="flex items-center gap-2">
                            <StatusLabel tone={s.tone} label={s.label} showCheck={info.sit === 'dia'} />
                            <span className="font-mono-num tabular-nums font-bold text-[#0B1F40] dark:text-[#F1F5FB]">
                              {brl(info.aberto)}
                            </span>
                          </div>
                          <div className="mt-0.5 flex items-center gap-1.5 text-[11px] text-[#4B5A73] dark:text-[#9DB2CE]">
                            <PortalAccessLabel allowed={info.acesso} />
                            {info.nextDueDate && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="font-mono-num">Venc. {formatDate(info.nextDueDate)}</span>
                              </>
                            )}
                          </div>
                        </td>

                        <td className="px-4 py-3 text-right align-top whitespace-nowrap">
                          <div className="inline-flex items-center justify-end gap-1">
                            <button
                              type="button"
                              data-testid={`client-open-painel-btn-${client.id}`}
                              onClick={() => {
                                setInspectClientId(client.id);
                                setInspectClientTab('painel');
                              }}
                              title={`Abrir ficha e contratos de ${client.nome}`}
                              className="inline-flex items-center gap-1 rounded-lg bg-[#0B1F40] dark:bg-[#D4A437] text-white dark:text-[#1A1305] px-2.5 py-1.5 text-xs font-bold hover:brightness-110 cursor-pointer whitespace-nowrap"
                            >
                              Abrir
                            </button>
                            <button
                              type="button"
                              onClick={() => openClientDialog(client)}
                              aria-label={`Editar ${client.nome}`}
                              title="Editar cliente"
                              className="p-1.5 rounded-lg text-[#4B5A73] dark:text-[#B3BFD3] hover:bg-[#F1F3F9] dark:hover:bg-[#17263F] cursor-pointer"
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </button>
                            {canManagePortal && (
                              <button
                                type="button"
                                onClick={() => openPermDialog(client)}
                                aria-label={`Permissões de ${client.nome}`}
                                title="Permissões e tutoriais do portal"
                                className="p-1.5 rounded-lg text-[#0E7A4F] dark:text-[#34D399] hover:bg-[#F1F3F9] dark:hover:bg-[#17263F] cursor-pointer"
                              >
                                <ShieldCheck className="h-3.5 w-3.5" />
                              </button>
                            )}
                            <div className="relative" data-client-row-menu>
                              <button
                                type="button"
                                data-testid={`client-row-more-${client.id}`}
                                aria-haspopup="menu"
                                aria-expanded={isMenuOpen}
                                aria-label={`Mais ações para ${client.nome}`}
                                title="Mais ações"
                                onClick={() =>
                                  setOpenRowMenuClientId((prev) =>
                                    prev === client.id ? null : client.id,
                                  )
                                }
                                className="p-1.5 rounded-lg border border-[#E0E4EC] dark:border-[#1E354D] text-[#4B5A73] dark:text-[#B3BFD3] hover:bg-[#F1F3F9] dark:hover:bg-[#17263F] cursor-pointer"
                              >
                                <MoreHorizontal className="h-3.5 w-3.5" />
                              </button>

                              {isMenuOpen && (
                                <div
                                  role="menu"
                                  aria-label={`Ações secundárias de ${client.nome}`}
                                  className="absolute right-0 mt-1.5 w-48 rounded-xl border border-[#D8E1EE] dark:border-[#1B3050] bg-white dark:bg-[#0D1B33] shadow-xl py-1.5 z-40 text-left"
                                >
                                  <button
                                    type="button"
                                    role="menuitem"
                                    data-testid={`client-open-plans-${client.id}`}
                                    onClick={() => {
                                      setOpenRowMenuClientId(null);
                                      setInspectClientId(client.id);
                                      setInspectClientTab('planos_contratos');
                                    }}
                                    className="w-full flex items-center gap-2 px-3 py-1.5 text-xs font-semibold text-[#0B1F40] dark:text-[#DCE7F7] hover:bg-[#F1F3F9] dark:hover:bg-[#17263F] cursor-pointer"
                                  >
                                    <FileSignature className="h-3.5 w-3.5 shrink-0 text-[#0F766E] dark:text-[#5EEAD4]" />
                                    Planos e Contratos
                                  </button>
                                  <button
                                    type="button"
                                    role="menuitem"
                                    onClick={() => {
                                      setOpenRowMenuClientId(null);
                                      onGoToClientArea(client.id);
                                    }}
                                    className="w-full flex items-center gap-2 px-3 py-1.5 text-xs font-semibold text-[#0B1F40] dark:text-[#DCE7F7] hover:bg-[#F1F3F9] dark:hover:bg-[#17263F] cursor-pointer"
                                  >
                                    <ExternalLink className="h-3.5 w-3.5 shrink-0 text-[#8C6A12] dark:text-[#D4A437]" />
                                    Arquivos do cliente
                                  </button>
                                  {info.acesso && (
                                    <button
                                      type="button"
                                      role="menuitem"
                                      onClick={() => {
                                        setOpenRowMenuClientId(null);
                                        openSharePortalModal(client);
                                      }}
                                      className="w-full flex items-center gap-2 px-3 py-1.5 text-xs font-semibold text-[#0E7A4F] dark:text-[#4CC38A] hover:bg-[#F1F3F9] dark:hover:bg-[#17263F] cursor-pointer"
                                    >
                                      <Link2 className="h-3.5 w-3.5 shrink-0" />
                                      Link do Portal
                                    </button>
                                  )}
                                  {onOpenClientDriveModal && (
                                    <button
                                      type="button"
                                      role="menuitem"
                                      onClick={() => {
                                        setOpenRowMenuClientId(null);
                                        onOpenClientDriveModal(client.id);
                                      }}
                                      className="w-full flex items-center gap-2 px-3 py-1.5 text-xs font-semibold text-[#0B1F40] dark:text-[#DCE7F7] hover:bg-[#F1F3F9] dark:hover:bg-[#17263F] cursor-pointer"
                                    >
                                      <HardDrive className="h-3.5 w-3.5 shrink-0 text-[#0E7A4F] dark:text-[#4CC38A]" />
                                      {client.driveFolder ? 'Google Drive vinculado' : 'Vincular Google Drive'}
                                    </button>
                                  )}
                                  {canDelete && !isSelfOfficeClient(client) && (
                                    <button
                                      type="button"
                                      role="menuitem"
                                      onClick={() => {
                                        setOpenRowMenuClientId(null);
                                        handleDeleteClient(client);
                                      }}
                                      className="w-full flex items-center gap-2 px-3 py-1.5 text-xs font-semibold text-[#B03A2E] dark:text-[#F07B6E] hover:bg-[#F1F3F9] dark:hover:bg-[#17263F] cursor-pointer border-t border-[#E8EDF5] dark:border-[#1E354D] mt-1 pt-2"
                                    >
                                      <Trash2 className="h-3.5 w-3.5 shrink-0" />
                                      Excluir cliente
                                    </button>
                                  )}
                                </div>
                              )}
                            </div>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            ) : (
              <div className="p-8 text-center space-y-3 text-sm text-[#4B5A73] dark:text-[#B3BFD3]">
                <p>
                  {activeFilterCount > 0
                    ? 'Nenhum cliente encontrado para os filtros aplicados.'
                    : 'Nenhum cliente cadastrado ainda.'}
                </p>
                {activeFilterCount > 0 ? (
                  <button
                    type="button"
                    onClick={clearClientFilters}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-[#CBD5E1] dark:border-[#243756] bg-white dark:bg-[#13233B] px-3.5 py-1.5 text-xs font-bold text-[#0B1F40] dark:text-[#F1F5F9] cursor-pointer"
                  >
                    <X className="h-3.5 w-3.5" />
                    Limpar filtros
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => openClientDialog()}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-[#0D9488] text-white px-3.5 py-1.5 text-xs font-bold cursor-pointer"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Cadastrar primeiro cliente
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
        );
      })()}

      {activeSubTab === 'acessos' && (() => {
        const externalClientList = state.c.filter(isExternalClientCompany);
        const targetLinkClient =
          externalClientList.find((c) => c.id === activeClientId) || externalClientList[0] || null;
        const selfRegUrl = targetLinkClient
          ? buildCompanyUserRegistrationLink(
              window.location.origin,
              targetLinkClient.id,
              getClientPortalToken(targetLinkClient, state.portalRequests) ||
                targetLinkClient.pt?.token,
            )
          : buildPortalRegistrationLink(window.location.origin);
        return (
        <div className="space-y-4">
          <section className="rounded-xl border border-[#8C6A12]/30 dark:border-[#D4A437]/30 bg-white dark:bg-[#111F36] p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="space-y-1">
              <h3 className="text-sm font-extrabold text-[#0B1F40] dark:text-[#F1F3F8]">
                Link do Portal para cadastro de usuários externos{targetLinkClient ? ` — ${targetLinkClient.nome}` : ''}
              </h3>
              <p className="text-xs text-[#4B5A73] dark:text-[#B3BFD3]">
                A empresa cadastra cada usuário externo por este link e solicita a liberação ao{' '}
                <strong>Auditor Master</strong>, que aprova e vincula o usuário exclusivamente à empresa solicitante.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <input
                type="text"
                readOnly
                aria-label="Link de cadastro de usuário externo para a Área do Cliente"
                value={selfRegUrl}
                onFocus={(e) => e.currentTarget.select()}
                className="w-full sm:w-80 rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-1.5 text-xs font-mono-num"
              />
              <button
                type="button"
                onClick={() => handleCopyText(selfRegUrl, 'Link de cadastro de usuário')}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#0B1F40] dark:bg-[#D4A437] text-white dark:text-[#1A1305] px-3 py-1.5 text-xs font-bold hover:brightness-110 cursor-pointer whitespace-nowrap"
              >
                <Copy className="h-3.5 w-3.5" />
                Copiar link de cadastro
              </button>
              {onOpenPortalRegistration && (
                <button
                  type="button"
                  onClick={() =>
                    onOpenPortalRegistration(
                      targetLinkClient?.id,
                      targetLinkClient
                        ? getClientPortalToken(targetLinkClient, state.portalRequests) ||
                            targetLinkClient.pt?.token
                        : undefined,
                    )
                  }
                  className="inline-flex items-center gap-1.5 rounded-xl border border-[#E0E4EC] dark:border-[#22314D] px-3 py-1.5 text-xs font-bold hover:bg-[#F1F3F9] dark:hover:bg-[#17263F] cursor-pointer whitespace-nowrap"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  Abrir cadastro
                </button>
              )}
              {onOpenUsersPermissions && (
                <button
                  type="button"
                  onClick={onOpenUsersPermissions}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-teal-500/40 bg-teal-50 dark:bg-teal-500/10 text-teal-800 dark:text-teal-200 px-3 py-1.5 text-xs font-bold hover:brightness-95 cursor-pointer whitespace-nowrap"
                >
                  Central do Auditor Master
                </button>
              )}
            </div>
          </section>

          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] p-3.5">
            <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[240px]">
              <input
                type="search"
                placeholder="Buscar por solicitante, empresa, e-mail..."
                value={reqSearch}
                onChange={(e) => setReqSearch(e.target.value)}
                className="flex-1 min-w-[200px] rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm"
              />
              <select
                aria-label="Filtrar solicitações"
                value={reqStatusFilter}
                onChange={(e) => setReqStatusFilter(e.target.value)}
                className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm"
              >
                <option value="">Todas situações</option>
                <option value="pendente">Pendentes</option>
                <option value="aprovado">Aprovados</option>
                <option value="bloqueado">Bloqueados</option>
              </select>
            </div>
            <button
              type="button"
              onClick={() => setNewReqModalOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#0B1F40] dark:bg-[#D4A437] text-white dark:text-[#1A1305] px-3.5 py-2 text-sm font-bold hover:brightness-110 cursor-pointer whitespace-nowrap"
            >
              <Plus className="h-4 w-4" />
              Novo acesso ao portal
            </button>
          </div>

          <section className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] overflow-x-auto">
            <div className="px-4 py-3 border-b border-[#E0E4EC] dark:border-[#22314D]">
              <h3 className="text-sm font-extrabold text-[#0B1F40] dark:text-[#F1F3F8]">
                Solicitações e cadastros de acesso ({filteredRequests.length})
              </h3>
            </div>
            {filteredRequests.length ? (
              <table className="w-full text-sm border-collapse min-w-[700px]">
                <thead>
                  <tr className="bg-[#F1F3F9] dark:bg-[#17263F] text-left text-xs font-bold uppercase tracking-wider text-[#4B5A73] dark:text-[#B3BFD3]">
                    <th className="px-4 py-2.5">Solicitante</th>
                    <th className="px-4 py-2.5">Empresa</th>
                    <th className="px-4 py-2.5">Contato</th>
                    <th className="px-4 py-2.5">Status</th>
                    <th className="px-4 py-2.5">Cliente vinculado</th>
                    <th className="px-4 py-2.5 text-right">Ações</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E0E4EC] dark:divide-[#22314D]">
                  {filteredRequests.map((req) => {
                    const rs = REQ_STATUS_MAP[req.status];
                    const linkedClient = req.cli ? state.c.find((c) => c.id === req.cli) : undefined;
                    return (
                      <tr key={req.id} className="hover:bg-[#F1F3F9]/60 dark:hover:bg-[#17263F]/60">
                        <td className="px-4 py-2.5">
                          <div className="font-bold">{req.nome}</div>
                          <div className="text-xs font-mono-num text-[#4B5A73] dark:text-[#B3BFD3]">
                            {req.doc || '—'} · {formatDate(req.criado)}
                          </div>
                        </td>
                        <td className="px-4 py-2.5">
                          <div>{req.empresa}</div>
                          {req.empresaDoc && (
                            <div className="text-xs font-mono-num text-[#4B5A73] dark:text-[#B3BFD3]">
                              {req.empresaDoc}
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-2.5 text-xs text-[#4B5A73] dark:text-[#B3BFD3]">
                          <div>{req.tel || '—'}</div>
                          <div>{req.email || ''}</div>
                        </td>
                        <td className="px-4 py-2.5">
                          <StatusLabel tone={rs.tone} label={rs.label} showCheck={req.status === 'aprovado'} />
                        </td>
                        <td className="px-4 py-2.5 text-xs">
                          {linkedClient ? linkedClient.nome : 'Não vinculado'}
                        </td>
                        <td className="px-4 py-2.5 text-right whitespace-nowrap space-x-2">
                          <button
                            type="button"
                            onClick={() => openReviewModal(req)}
                            className="inline-flex items-center gap-1 text-xs font-bold text-[#8C6A12] dark:text-[#D4A437] hover:underline cursor-pointer"
                          >
                            <UserCheck className="h-3.5 w-3.5" />
                            Revisar
                          </button>
                          {req.status === 'aprovado' && linkedClient ? (
                            <>
                              <button
                                type="button"
                                onClick={() => openSharePortalModal(linkedClient, req.portalToken)}
                                className="inline-flex items-center gap-1 text-xs font-bold text-[#0E7A4F] dark:text-[#4CC38A] hover:underline cursor-pointer"
                              >
                                <Link2 className="h-3.5 w-3.5" />
                                Link do portal
                              </button>
                              <button
                                type="button"
                                onClick={() => onOpenClientSimulator(linkedClient.id)}
                                className="text-xs font-bold text-[#0B1F40] dark:text-[#7FA6EB] hover:underline cursor-pointer"
                              >
                                Simular portal
                              </button>
                            </>
                          ) : (
                            <span className="text-[11px] text-[#4B5A73] dark:text-[#B3BFD3]">
                              {req.status === 'pendente'
                                ? 'Aguardando aceite do contador'
                                : 'Acesso bloqueado'}
                            </span>
                          )}
                          {req.status === 'pendente' && req.portalToken && (
                            <button
                              type="button"
                              onClick={() =>
                                handleCopyText(
                                  buildPortalRequestLink(
                                    window.location.origin,
                                    req.id,
                                    req.portalToken,
                                  ),
                                  'Link de acompanhamento',
                                )
                              }
                              className="inline-flex items-center gap-1 text-xs font-bold text-[#0B1F40] dark:text-[#7FA6EB] hover:underline cursor-pointer"
                            >
                              <Copy className="h-3.5 w-3.5" />
                              Link acomp.
                            </button>
                          )}
                          {(canDelete || canManagePortal) && (
                            <button
                              type="button"
                              onClick={() => handleDeleteRequest(req)}
                              aria-label={`Excluir solicitação de ${req.empresa}`}
                              className="inline-flex items-center gap-1 text-xs font-bold text-[#B03A2E] dark:text-[#F07B6E] hover:underline cursor-pointer"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                              Excluir
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            ) : (
              <div className="p-8 text-center text-sm text-[#4B5A73] dark:text-[#B3BFD3]">
                Nenhuma solicitação registrada.
              </div>
            )}
          </section>

          <section className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] overflow-x-auto">
            <div className="px-4 py-3 border-b border-[#E0E4EC] dark:border-[#22314D]">
              <h3 className="text-sm font-extrabold text-[#0B1F40] dark:text-[#F1F3F8]">
                Arquivos recebidos pelo portal do cliente ({state.clientUploads.length})
              </h3>
            </div>
            {state.clientUploads.length ? (
              <table className="w-full text-sm border-collapse min-w-[640px]">
                <thead>
                  <tr className="bg-[#F1F3F9] dark:bg-[#17263F] text-left text-xs font-bold uppercase tracking-wider text-[#4B5A73] dark:text-[#B3BFD3]">
                    <th className="px-4 py-2.5">Arquivo</th>
                    <th className="px-4 py-2.5">Cliente</th>
                    <th className="px-4 py-2.5">Tipo</th>
                    <th className="px-4 py-2.5">Data</th>
                    <th className="px-4 py-2.5 text-right">Tamanho</th>
                    <th className="px-4 py-2.5 text-right">Ações</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E0E4EC] dark:divide-[#22314D]">
                  {state.clientUploads.map((up) => {
                    const cliName = state.c.find((c) => c.id === up.cli)?.nome || '—';
                    const tpName = state.tp.find((t) => t.id === up.tp)?.nome || 'Outros documentos';
                    return (
                      <tr key={up.id}>
                        <td className="px-4 py-2.5 font-semibold">{up.n}</td>
                        <td className="px-4 py-2.5">{cliName}</td>
                        <td className="px-4 py-2.5">{tpName}</td>
                        <td className="px-4 py-2.5 font-mono-num">{formatDate(up.dt)}</td>
                        <td className="px-4 py-2.5 text-right font-mono-num">{formatFileSize(up.t)}</td>
                        <td className="px-4 py-2.5 text-right whitespace-nowrap space-x-2">
                          <button
                            type="button"
                            onClick={() =>
                              onPreviewFile({
                                mode: 'preview',
                                name: up.n,
                                url: up.u,
                                aid: up.aid,
                                docId: up.id,
                                driveWebViewLink: up.driveWebViewLink,
                              })
                            }
                            className="text-xs font-bold text-[#8C6A12] dark:text-[#D4A437] hover:underline cursor-pointer"
                          >
                            Visualizar
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDownloadUpload(up)}
                            className="text-xs font-bold text-[#8C6A12] dark:text-[#D4A437] hover:underline cursor-pointer"
                          >
                            Baixar
                          </button>
                          <button
                            type="button"
                            onClick={() => handleArchiveUpload(up)}
                            className="text-xs font-bold text-[#0E7A4F] dark:text-[#4CC38A] hover:underline cursor-pointer"
                          >
                            Arquivar
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteUpload(up)}
                            className="text-xs font-bold text-[#B03A2E] dark:text-[#F07B6E] hover:underline cursor-pointer"
                          >
                            Excluir
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            ) : (
              <div className="p-6 text-center text-sm text-[#4B5A73] dark:text-[#B3BFD3]">
                Nenhum arquivo pendente enviado pelos clientes.
              </div>
            )}
          </section>
        </div>
        );
      })()}

      {/* Client CRUD Modal */}
      <Modal
        open={clientModal.open}
        title={clientModal.editing ? 'Editar cliente' : 'Novo cliente — Receita Federal'}
        onClose={() => setClientModal({ open: false })}
        maxWidthClass="max-w-2xl"
      >
        <form onSubmit={handleSaveClient} className="space-y-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#D4A437]/30 bg-[#FAFBFD] dark:bg-[#0D1A2E] px-3 py-2">
            <div className="min-w-0">
              <p className="text-xs font-extrabold text-[#0B1F40] dark:text-[#F1F3F8]">
                Cadastro rápido por voz
              </p>
              <p className="text-[11px] text-[#4B5A73] dark:text-[#B3BFD3]">
                Dite razão social ou nome, CNPJ/CPF, regime tributário, telefone, e-mail e endereço.
              </p>
            </div>
            <VoiceFormButton
              context={clientVoiceContext}
              onApplyValues={handleApplyClientVoice}
              sessionKey={clientModal.editing?.id || 'novo-cliente'}
              compact
              onNotify={onNotify}
              exampleHint="Cadastre a empresa Horizonte Serviços Ltda, CNPJ 12345678000190, Simples Nacional, telefone 11 98765-4321, e-mail contato@horizonte.com.br, em São Paulo SP."
            />
          </div>

          {/* Tipo de Pessoa Selector */}
          <div className="grid grid-cols-2 gap-2 rounded-xl border border-[#E0E4EC] dark:border-[#1E354D] bg-[#F4F6FA] dark:bg-[#0A1424] p-1">
            <button
              type="button"
              aria-pressed={fDocType === 'cnpj'}
              onClick={() => {
                setFDocType('cnpj');
                setRfbCpfResult(null);
                setRfbError('');
                if (fDoc) setFDoc(formatCpfOrCnpj(fDoc));
              }}
              className={`inline-flex items-center justify-center gap-2 rounded-lg py-2 px-3 text-xs font-extrabold transition cursor-pointer ${
                fDocType === 'cnpj'
                  ? 'bg-gradient-to-r from-[#0B1F40] via-[#0F3558] to-[#0E7A4F] text-white shadow-xs'
                  : 'text-[#4B5A73] dark:text-[#B3BFD3] hover:text-[#0B1F40] dark:hover:text-white'
              }`}
            >
              <Building2 className="h-4 w-4" />
              Pessoa Jurídica · CNPJ
            </button>
            <button
              type="button"
              aria-pressed={fDocType === 'cpf'}
              onClick={() => {
                setFDocType('cpf');
                setRfbCnpjResult(null);
                setRfbError('');
                if (fDoc) setFDoc(formatCpfOrCnpj(onlyDigits(fDoc).slice(0, 11)));
              }}
              className={`inline-flex items-center justify-center gap-2 rounded-lg py-2 px-3 text-xs font-extrabold transition cursor-pointer ${
                fDocType === 'cpf'
                  ? 'bg-gradient-to-r from-[#0B1F40] via-[#0F3558] to-[#0E7A4F] text-white shadow-xs'
                  : 'text-[#4B5A73] dark:text-[#B3BFD3] hover:text-[#0B1F40] dark:hover:text-white'
              }`}
            >
              <User className="h-4 w-4" />
              Pessoa Física · CPF
            </button>
          </div>

          {/* Código único do cliente (CLI-XXXX) */}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F8FAFD] dark:bg-[#0B192B] px-3 py-2 text-xs">
            <div className="min-w-0">
              <label
                htmlFor="client-modal-code-input"
                className="font-bold text-[#4B5A73] dark:text-[#B3BFD3] block"
              >
                Código único do cliente
              </label>
              <span className="text-[11px] text-[#64748B] dark:text-[#94A3B8]">
                Padrão sequencial CLI-0001 (editável com validação de duplicidade)
              </span>
            </div>
            <div className="flex items-center gap-1.5">
              <input
                id="client-modal-code-input"
                data-testid="client-modal-code-input"
                type="text"
                value={fCodigo}
                onChange={(e) => setFCodigo(e.target.value.toUpperCase())}
                placeholder="CLI-0001"
                className="w-28 rounded-lg border border-[#CBD5E1] dark:border-[#22314D] bg-white dark:bg-[#0A1424] px-2.5 py-1 text-xs font-mono-num font-extrabold text-[#0F766E] dark:text-[#5EEAD4]"
              />
              <button
                type="button"
                onClick={() => setFCodigo(generateNextClientCode(state.c))}
                className="inline-flex items-center gap-1 rounded-lg border border-[#CBD5E1] dark:border-[#22314D] bg-white dark:bg-[#13233B] px-2 py-1 text-[11px] font-bold text-[#0B1F40] dark:text-[#E2E8F0] hover:border-[#0D9488] cursor-pointer whitespace-nowrap"
              >
                <RefreshCw className="h-3 w-3" />
                Próximo
              </button>
            </div>
          </div>

          {/* Documento + Consulta Receita Federal */}
          <div className="rounded-xl border border-[#0E7A4F]/25 dark:border-[#10B981]/25 bg-[#F8FAFD] dark:bg-[#0B192B] p-3.5 space-y-2.5">
            <TypedDocumentInput
              label={
                fDocType === 'cnpj'
                  ? 'CNPJ (consulta automática na Receita Federal)'
                  : 'CPF (validação e consulta na Receita Federal)'
              }
              docType={fDocType}
              value={fDoc}
              onChange={(formatted) => {
                setFDoc(formatted);
                setRfbError('');
                const digits = onlyDigits(formatted);
                if (
                  fDocType === 'cnpj' &&
                  digits.length === 14 &&
                  !clientModal.editing &&
                  digits !== lastAutoCnpjRef.current &&
                  validateDocumentByType(formatted, 'cnpj').status === 'valid'
                ) {
                  lastAutoCnpjRef.current = digits;
                  void handleLookupClientRfb(formatted, 'cnpj');
                }
              }}
              onLookupRfb={() => void handleLookupClientRfb()}
              lookupLoading={rfbLoading}
              lookupLabel={
                fDocType === 'cnpj' ? 'Consultar Receita Federal' : 'Validar / Consultar RFB'
              }
              inputBgClass="bg-white dark:bg-[#0A1424]"
            />

            {rfbError && (
              <div
                role="alert"
                className="rounded-lg border border-[#B03A2E]/30 bg-[#FEF2F2] dark:bg-[#2A1B22] px-3 py-2 text-xs font-semibold text-[#B03A2E] dark:text-[#F07B6E]"
              >
                {rfbError}
              </div>
            )}

            {rfbCnpjResult && (
              <div className="rounded-lg border border-[#0E7A4F]/35 bg-[#0E7A4F]/8 dark:bg-[#0E7A4F]/15 p-3 space-y-2 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="font-extrabold text-[#0E7A4F] dark:text-[#34D399] flex items-center gap-1.5">
                    <CheckCircle2 className="h-4 w-4 shrink-0" />
                    <span>Dados atualizados — {rfbCnpjResult.fonte}</span>
                  </div>
                  <span
                    className={`rounded-md px-2 py-0.5 text-[10px] font-extrabold ${
                      rfbCnpjResult.statusSistema === 'ativo'
                        ? 'bg-[#0E7A4F]/15 text-[#0E7A4F] dark:text-[#34D399]'
                        : 'bg-[#B03A2E]/15 text-[#B03A2E] dark:text-[#F07B6E]'
                    }`}
                  >
                    {rfbCnpjResult.situacaoCadastral}
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1 text-[11px] text-[#0B1F40] dark:text-[#E2E8F0]">
                  {rfbCnpjResult.nomeFantasia && (
                    <div>
                      <span className="font-bold text-[#4B5A73] dark:text-[#94A3B8]">Fantasia:</span>{' '}
                      {rfbCnpjResult.nomeFantasia}
                    </div>
                  )}
                  {rfbCnpjResult.dataAbertura && (
                    <div>
                      <span className="font-bold text-[#4B5A73] dark:text-[#94A3B8]">Abertura:</span>{' '}
                      {formatDate(rfbCnpjResult.dataAbertura)}
                    </div>
                  )}
                  {rfbCnpjResult.porte && (
                    <div>
                      <span className="font-bold text-[#4B5A73] dark:text-[#94A3B8]">Porte:</span>{' '}
                      {rfbCnpjResult.porte}
                    </div>
                  )}
                  {rfbCnpjResult.naturezaJuridica && (
                    <div className="truncate">
                      <span className="font-bold text-[#4B5A73] dark:text-[#94A3B8]">Natureza:</span>{' '}
                      {rfbCnpjResult.naturezaJuridica}
                    </div>
                  )}
                  {rfbCnpjResult.cnaeDescricao && (
                    <div className="sm:col-span-2">
                      <span className="font-bold text-[#4B5A73] dark:text-[#94A3B8]">Atividade:</span>{' '}
                      {rfbCnpjResult.cnaeCodigo} — {rfbCnpjResult.cnaeDescricao}
                    </div>
                  )}
                  {rfbCnpjResult.capitalSocial > 0 && (
                    <div>
                      <span className="font-bold text-[#4B5A73] dark:text-[#94A3B8]">Capital social:</span>{' '}
                      <span className="font-mono-num">{brl(rfbCnpjResult.capitalSocial)}</span>
                    </div>
                  )}
                  {rfbCnpjResult.qsa.length > 0 && (
                    <div className="sm:col-span-2">
                      <span className="font-bold text-[#4B5A73] dark:text-[#94A3B8]">
                        Quadro societário ({rfbCnpjResult.qsa.length}):
                      </span>{' '}
                      {rfbCnpjResult.qsa
                        .slice(0, 3)
                        .map((s) => (s.qualificacao ? `${s.nome} (${s.qualificacao})` : s.nome))
                        .join(' · ')}
                      {rfbCnpjResult.qsa.length > 3 ? ` +${rfbCnpjResult.qsa.length - 3}` : ''}
                    </div>
                  )}
                </div>
              </div>
            )}

            {rfbCpfResult && (
              <div className="rounded-lg border border-[#0E7A4F]/35 bg-[#0E7A4F]/8 dark:bg-[#0E7A4F]/15 p-3 space-y-2 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="font-extrabold text-[#0E7A4F] dark:text-[#34D399] flex items-center gap-1.5">
                    <CheckCircle2 className="h-4 w-4 shrink-0" />
                    <span>{rfbCpfResult.fonte}</span>
                  </div>
                  <span className="rounded-md bg-[#0E7A4F]/15 px-2 py-0.5 text-[10px] font-extrabold text-[#0E7A4F] dark:text-[#34D399]">
                    {rfbCpfResult.regiaoFiscal.description}
                  </span>
                </div>
                <p className="text-[11px] text-[#0B1F40] dark:text-[#E2E8F0] leading-relaxed">
                  {rfbCpfResult.message}
                </p>
                {rfbCpfResult.localMatch && (
                  <div className="text-[11px] font-semibold text-[#0E7A4F] dark:text-[#34D399]">
                    Dados preenchidos automaticamente a partir de: {rfbCpfResult.localMatch.sourceLabel}.
                  </div>
                )}
                <a
                  href={rfbCpfResult.consultaOficialUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 text-[11px] font-extrabold text-[#0F3558] dark:text-[#38BDF8] hover:underline"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  Abrir consulta oficial de situação cadastral do CPF na Receita Federal
                </a>
              </div>
            )}
          </div>

          <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
            {fDocType === 'cnpj' ? 'Razão social *' : 'Nome completo *'}
            <input
              required
              value={fNome}
              onChange={(e) => setFNome(e.target.value)}
              placeholder={
                fDocType === 'cnpj'
                  ? 'Ex.: Comércio Exemplo Ltda'
                  : 'Ex.: João da Silva Pereira'
              }
              className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal text-[#0B1F40] dark:text-[#F1F3F8]"
            />
          </label>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <TypedPhoneInput
              label="Telefone / WhatsApp"
              phoneKind={fPhoneKind}
              onPhoneKindChange={setFPhoneKind}
              value={fTel}
              onChange={setFTel}
            />
            <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
              E-mail
              <input
                type="email"
                value={fEmail}
                onChange={(e) => setFEmail(e.target.value)}
                placeholder="contato@empresa.com.br"
                className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal"
              />
            </label>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
              Regime tributário
              <select
                value={fRegime}
                onChange={(e) => setFRegime(e.target.value as TaxRegime)}
                className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal"
              >
                {Object.entries(TAX_REGIME_LABELS).map(([k, lbl]) => (
                  <option key={k} value={k}>
                    {lbl}
                  </option>
                ))}
              </select>
            </label>
            <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
              CNAE principal
              <input
                value={fCnae}
                onChange={(e) => setFCnae(e.target.value)}
                onBlur={() => setFCnae((prev) => formatCnae(prev))}
                placeholder="Ex.: 6201-5/01"
                className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal font-mono-num"
              />
            </label>
            <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
              Situação cadastral
              <select
                value={fStatus}
                onChange={(e) => setFStatus(e.target.value as ClientStatus)}
                className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal"
              >
                <option value="ativo">Ativo</option>
                <option value="em_implantacao">Em implantação</option>
                <option value="inativo">Inativo</option>
              </select>
            </label>
          </div>

          <div className="rounded-xl border border-[#DCE3EE] dark:border-[#22314D] bg-[#F8FAFD] dark:bg-[#0D192D] p-3.5 space-y-3">
            <div className="text-[11px] font-extrabold uppercase tracking-wider text-[#0B1F40] dark:text-[#F0C85B]">
              Enquadramento Contábil e Operacional
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
                Porte
                <select
                  value={fPorte}
                  onChange={(e) => setFPorte(e.target.value as CompanySize)}
                  className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#0A1424] px-3 py-2 text-xs font-normal"
                >
                  {(Object.keys(COMPANY_SIZE_LABELS) as CompanySize[]).map((k) => (
                    <option key={k} value={k}>
                      {COMPANY_SIZE_LABELS[k]}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
                Atividade econômica
                <select
                  value={fAtividade}
                  onChange={(e) => setFAtividade(e.target.value as CompanyActivitySector)}
                  className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#0A1424] px-3 py-2 text-xs font-normal"
                >
                  {(Object.keys(COMPANY_ACTIVITY_LABELS) as CompanyActivitySector[]).map((k) => (
                    <option key={k} value={k}>
                      {COMPANY_ACTIVITY_LABELS[k]}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
                Norma contábil (CFC)
                <select
                  value={fEnquadramentoContabil}
                  onChange={(e) =>
                    setFEnquadramentoContabil(e.target.value as AccountingStandardCode)
                  }
                  className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#0A1424] px-3 py-2 text-xs font-normal"
                >
                  {(Object.keys(ACCOUNTING_STANDARD_LABELS) as AccountingStandardCode[]).map((k) => (
                    <option key={k} value={k}>
                      {ACCOUNTING_STANDARD_LABELS[k]}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
                Regime de reconhecimento
                <select
                  value={fReconhecimento}
                  onChange={(e) => setFReconhecimento(e.target.value as RecognitionBasis)}
                  className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#0A1424] px-3 py-2 text-xs font-normal"
                >
                  {(Object.keys(RECOGNITION_BASIS_LABELS) as RecognitionBasis[]).map((k) => (
                    <option key={k} value={k}>
                      {RECOGNITION_BASIS_LABELS[k]}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
                Periodicidade de apuração
                <select
                  value={fPeriodicidade}
                  onChange={(e) => setFPeriodicidade(e.target.value as TaxFilingPeriodicity)}
                  className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#0A1424] px-3 py-2 text-xs font-normal"
                >
                  {(Object.keys(TAX_PERIODICITY_LABELS) as TaxFilingPeriodicity[]).map((k) => (
                    <option key={k} value={k}>
                      {TAX_PERIODICITY_LABELS[k]}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
                Natureza jurídica
                <input
                  value={fNaturezaJuridica}
                  onChange={(e) => setFNaturezaJuridica(e.target.value)}
                  placeholder="Ex.: Sociedade Ltda (SLU)"
                  className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#0A1424] px-3 py-2 text-xs font-normal"
                />
              </label>
              <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
                Inscrição Estadual (IE)
                <input
                  value={fInscricaoEstadual}
                  onChange={(e) => setFInscricaoEstadual(e.target.value)}
                  placeholder="Número ou Isento"
                  className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#0A1424] px-3 py-2 text-xs font-normal font-mono-num"
                />
              </label>
              <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
                Inscrição Municipal (IM)
                <input
                  value={fInscricaoMunicipal}
                  onChange={(e) => setFInscricaoMunicipal(e.target.value)}
                  placeholder="Número municipal"
                  className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#0A1424] px-3 py-2 text-xs font-normal font-mono-num"
                />
              </label>
              <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
                Contador responsável
                <input
                  value={fResponsavelContabil}
                  onChange={(e) => setFResponsavelContabil(e.target.value)}
                  placeholder="Nome do responsável técnico"
                  className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#0A1424] px-3 py-2 text-xs font-normal"
                />
              </label>
            </div>
            <div className="flex flex-wrap gap-4 pt-0.5">
              <label className="inline-flex items-center gap-2 text-xs font-semibold text-[#0B1F40] dark:text-[#F1F3F8] cursor-pointer">
                <input
                  type="checkbox"
                  checked={fUsaEstoque}
                  onChange={(e) => setFUsaEstoque(e.target.checked)}
                  className="h-4 w-4 accent-[#0B1F40]"
                />
                Controla estoque / mercadorias
              </label>
              <label className="inline-flex items-center gap-2 text-xs font-semibold text-[#0B1F40] dark:text-[#F1F3F8] cursor-pointer">
                <input
                  type="checkbox"
                  checked={fPossuiFolha}
                  onChange={(e) => setFPossuiFolha(e.target.checked)}
                  className="h-4 w-4 accent-[#0B1F40]"
                />
                Possui folha de pagamento / pró-labore
              </label>
            </div>
          </div>

          <AddressFields
            value={fAddress}
            onChange={setFAddress}
            showSummaryPreview
            title="Endereço da empresa / cliente"
          />
          <ManualSignatureUploadField
            value={fAssinaturaManualUrl}
            signerName={fAssinaturaManualNome}
            onChange={({ imageUrl, signerName }) => {
              setFAssinaturaManualUrl(imageUrl);
              setFAssinaturaManualNome(signerName || '');
            }}
            title="Assinatura manual da empresa (imagem)"
            subtitle="Suba a imagem da assinatura desta empresa para aplicar automaticamente ao finalizar recibos, orçamentos, contratos e demais documentos emitidos."
            placeholderSignerName={fNome ? `${fNome} — Responsável Legal` : 'Ex.: Responsável Legal'}
            compact
            testIdPrefix="client-manual-signature"
            onNotify={onNotify}
          />
          <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
            Observações
            <textarea
              rows={2}
              value={fObs}
              onChange={(e) => setFObs(e.target.value)}
              className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal"
            />
          </label>
          {!clientModal.editing && (
            <>
              {/* Integrated Plan Selection & Automatic Contract Generation */}
              <div
                data-testid="client-modal-plan-section"
                className="rounded-xl border border-[#0D9488]/30 dark:border-[#2DD4BF]/30 bg-[#F0FDFA]/55 dark:bg-[#0B2229]/55 p-3.5 space-y-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-[11px] font-extrabold uppercase tracking-wider text-[#0F766E] dark:text-[#5EEAD4]">
                      Plano de Serviços e Contrato Automático
                    </div>
                    <p className="text-[11px] text-[#4B5A73] dark:text-[#9DB2CE]">
                      Selecione o plano contratado para incorporar as condições comerciais e gerar o contrato automaticamente ao salvar o cliente.
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
                    Plano contratado
                    <select
                      data-testid="client-modal-plan-select"
                      value={fContractPlanId}
                      onChange={(e) => {
                        const nextId = e.target.value;
                        setFContractPlanId(nextId);
                        const chosen = state.pl.find((p) => p.id === nextId);
                        if (chosen) {
                          if (chosen.reajusteIndice) setFContractIndice(chosen.reajusteIndice);
                          const firstTier = chosen.precos[0];
                          setFContractTierVal(firstTier ? String(firstTier.valor) : '');
                          setFContractValor(firstTier ? String(firstTier.valor) : '650');
                        } else {
                          setFContractTierVal('');
                          setFContractValor('');
                        }
                      }}
                      className="mt-1 w-full rounded-xl border border-[#DCE5F2] dark:border-[#223859] bg-white dark:bg-[#0A1424] px-3 py-2 text-xs font-normal text-[#0B1F40] dark:text-[#F1F5FB]"
                    >
                      <option value="">Definir plano posteriormente</option>
                      {activeCatalogPlans.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.nome}
                        </option>
                      ))}
                    </select>
                  </label>

                  {selectedOnboardingPlan && (
                    <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
                      Faixa de honorários
                      <select
                        value={fContractTierVal}
                        onChange={(e) => {
                          setFContractTierVal(e.target.value);
                          if (e.target.value) setFContractValor(e.target.value);
                        }}
                        className="mt-1 w-full rounded-xl border border-[#DCE5F2] dark:border-[#223859] bg-white dark:bg-[#0A1424] px-3 py-2 text-xs font-normal text-[#0B1F40] dark:text-[#F1F5FB]"
                      >
                        <option value="">Valor personalizado</option>
                        {selectedOnboardingPlan.precos.map((t) => (
                          <option key={t.id} value={String(t.valor)}>
                            {t.r} — {brl(t.valor)}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
                </div>

                {selectedOnboardingPlan && (
                  <>
                    <div className="rounded-lg border border-[#DCE5F2] dark:border-[#1E354D] bg-white/90 dark:bg-[#0A1424]/80 px-3 py-2 text-xs space-y-1">
                      <div className="font-bold text-[#0B1F40] dark:text-[#F1F5FB]">
                        {selectedOnboardingPlan.nome} ·{' '}
                        {PLAN_BILLING_CYCLE_LABELS[selectedOnboardingPlan.periodicidade || 'mensal']} ·{' '}
                        Reajuste {PLAN_ADJUSTMENT_INDEX_LABELS[fContractIndice]}
                      </div>
                      {selectedOnboardingPlan.desc && (
                        <div className="text-[11px] text-[#4B5A73] dark:text-[#9DB2CE]">
                          {selectedOnboardingPlan.desc}
                        </div>
                      )}
                      {selectedOnboardingPlan.beneficios && selectedOnboardingPlan.beneficios.length > 0 && (
                        <div className="text-[11px] text-[#0F766E] dark:text-[#5EEAD4]">
                          Serviços incluídos: {selectedOnboardingPlan.beneficios.join(' · ')}
                        </div>
                      )}
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                      <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
                        Valor mensal (R$)
                        <input
                          type="number"
                          step="0.01"
                          min="0.01"
                          data-testid="client-modal-plan-valor"
                          value={fContractValor}
                          onChange={(e) => setFContractValor(e.target.value)}
                          className="mt-1 w-full rounded-xl border border-[#DCE5F2] dark:border-[#223859] bg-white dark:bg-[#0A1424] px-2.5 py-1.5 text-xs font-mono-num"
                        />
                      </label>
                      <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
                        Dia venc.
                        <input
                          type="number"
                          min="1"
                          max="31"
                          value={fContractDia}
                          onChange={(e) => setFContractDia(e.target.value)}
                          className="mt-1 w-full rounded-xl border border-[#DCE5F2] dark:border-[#223859] bg-white dark:bg-[#0A1424] px-2.5 py-1.5 text-xs font-mono-num"
                        />
                      </label>
                      <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
                        Início vigência
                        <input
                          type="date"
                          value={fContractInicio}
                          onChange={(e) => {
                            setFContractInicio(e.target.value);
                            const m = Number(fContractPrazo);
                            if (m > 0 && e.target.value) {
                              setFContractFim(computeContractEndDate(e.target.value, m) || '');
                            }
                          }}
                          className="mt-1 w-full rounded-xl border border-[#DCE5F2] dark:border-[#223859] bg-white dark:bg-[#0A1424] px-2.5 py-1.5 text-xs font-mono-num"
                        />
                      </label>
                      <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
                        Prazo (meses)
                        <input
                          type="number"
                          min="0"
                          max="60"
                          value={fContractPrazo}
                          onChange={(e) => {
                            setFContractPrazo(e.target.value);
                            const m = Number(e.target.value);
                            setFContractFim(
                              m > 0 ? computeContractEndDate(fContractInicio || today, m) || '' : '',
                            );
                          }}
                          className="mt-1 w-full rounded-xl border border-[#DCE5F2] dark:border-[#223859] bg-white dark:bg-[#0A1424] px-2.5 py-1.5 text-xs font-mono-num"
                        />
                      </label>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                      <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
                        Forma de pagamento
                        <select
                          value={fContractForma}
                          onChange={(e) => setFContractForma(e.target.value)}
                          className="mt-1 w-full rounded-xl border border-[#DCE5F2] dark:border-[#223859] bg-white dark:bg-[#0A1424] px-2.5 py-1.5 text-xs font-normal"
                        >
                          {PAYMENT_METHODS.map((pm) => (
                            <option key={pm} value={pm}>
                              {pm}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
                        Vencimento / Término
                        <input
                          type="date"
                          value={fContractFim}
                          onChange={(e) => setFContractFim(e.target.value)}
                          className="mt-1 w-full rounded-xl border border-[#DCE5F2] dark:border-[#223859] bg-white dark:bg-[#0A1424] px-2.5 py-1.5 text-xs font-mono-num"
                        />
                      </label>
                      <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
                        Condições comerciais
                        <input
                          type="text"
                          value={fContractObs}
                          onChange={(e) => setFContractObs(e.target.value)}
                          placeholder="Ex.: Desconto 1º mês, carência..."
                          className="mt-1 w-full rounded-xl border border-[#DCE5F2] dark:border-[#223859] bg-white dark:bg-[#0A1424] px-2.5 py-1.5 text-xs font-normal"
                        />
                      </label>
                    </div>

                    <label className="flex items-center gap-2 text-xs font-semibold text-[#0B1F40] dark:text-[#F1F3F8] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={fContractGenParcels}
                        onChange={(e) => setFContractGenParcels(e.target.checked)}
                        className="h-4 w-4 accent-[#0B1F40]"
                      />
                      Gerar automaticamente o contrato preenchido e as parcelas de honorários no Contas a Receber
                    </label>
                  </>
                )}
              </div>
            </>
          )}
          {clientModal.editing && onOpenClientDriveModal && (
            <div className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F8FAFD] dark:bg-[#0D192D] px-3 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-2 min-w-0">
                <HardDrive
                  className={`h-4 w-4 shrink-0 ${
                    clientModal.editing.driveFolder
                      ? 'text-[#0E7A4F] dark:text-[#4CC38A]'
                      : 'text-[#4B5A73] dark:text-[#B3BFD3]'
                  }`}
                />
                <div className="min-w-0">
                  <div className="font-bold text-[#0B1F40] dark:text-[#F1F3F8] truncate">
                    {clientModal.editing.driveFolder
                      ? `Pasta Drive: ${clientModal.editing.driveFolder.folderName}`
                      : 'Google Drive não vinculado'}
                  </div>
                  <div className="text-[11px] text-[#4B5A73] dark:text-[#B3BFD3]">
                    {clientModal.editing.driveFolder
                      ? clientModal.editing.driveFolder.autoSync !== false
                        ? 'Envio automático ativado ao salvar arquivos'
                        : 'Envio automático pausado'
                      : 'Vincule uma pasta para enviar arquivos automaticamente'}
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => onOpenClientDriveModal(clientModal.editing!.id)}
                className="rounded-lg border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] px-2.5 py-1 text-xs font-bold text-[#0E7A4F] dark:text-[#4CC38A] hover:border-[#0E7A4F] cursor-pointer"
              >
                {clientModal.editing.driveFolder ? 'Gerenciar Drive' : 'Vincular Drive'}
              </button>
            </div>
          )}
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setClientModal({ open: false })}
              className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] px-4 py-2 text-sm font-bold cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              className="rounded-xl bg-gradient-to-r from-[#0B1F40] via-[#0F3558] to-[#0E7A4F] text-white px-4 py-2 text-sm font-bold hover:brightness-110 cursor-pointer"
            >
              Salvar cliente
            </button>
          </div>
        </form>
      </Modal>

      {/* Permissions Modal */}
      <Modal
        open={Boolean(permClient)}
        title={`Permissões do portal — ${permClient?.nome || ''}`}
        maxWidthClass="max-w-3xl"
        onClose={() => setPermClient(null)}
      >
        <div className="space-y-4">
          <div className="inline-flex rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F1F3F9] dark:bg-[#17263F] p-1 gap-1">
            <button
              type="button"
              onClick={() => setPermModalTab('permissoes')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer whitespace-nowrap ${
                permModalTab === 'permissoes'
                  ? 'bg-white dark:bg-[#111F36] text-[#0B1F40] dark:text-[#F1F3F8] shadow-xs'
                  : 'text-[#4B5A73] dark:text-[#B3BFD3]'
              }`}
            >
              Módulos e Permissões do Portal
            </button>
            <button
              type="button"
              data-testid="client-perm-modal-tutoriais-tab"
              onClick={() => setPermModalTab('tutoriais')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer whitespace-nowrap ${
                permModalTab === 'tutoriais'
                  ? 'bg-white dark:bg-[#111F36] text-[#0B1F40] dark:text-[#F1F3F8] shadow-xs'
                  : 'text-[#4B5A73] dark:text-[#B3BFD3]'
              }`}
            >
              Tutoriais da Empresa
            </button>
          </div>

          {permModalTab === 'tutoriais' && permClient ? (
            <div className="space-y-3">
              <TutorialAccessManagerPanel
                state={state}
                currentUserRole={currentUserRole}
                actorName={actorName}
                fixedClientId={permClient.id}
                compact
                onUpdateState={onUpdateState}
                onNotify={onNotify}
              />
              <div className="flex justify-end pt-2">
                <button
                  type="button"
                  onClick={() => setPermClient(null)}
                  className="rounded-xl bg-[#0B1F40] dark:bg-[#D4A437] text-white dark:text-[#1A1305] px-4 py-2 text-sm font-bold cursor-pointer"
                >
                  Concluir
                </button>
              </div>
            </div>
          ) : (
            <form onSubmit={handleSavePermissions} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
                  Situação do cadastro
                  <select
                    value={pActive}
                    onChange={(e) => setPActive(e.target.value as ClientStatus)}
                    className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal"
                  >
                    <option value="ativo">Ativo</option>
                    <option value="em_implantacao">Em implantação</option>
                    <option value="inativo">Inativo</option>
                  </select>
                </label>
                <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
                  Acesso ao portal
                  <select
                    value={pPortalOn ? '1' : '0'}
                    onChange={(e) => setPPortalOn(e.target.value === '1')}
                    className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal"
                  >
                    <option value="1">Liberado</option>
                    <option value="0">Bloqueado</option>
                  </select>
                </label>
              </div>

              <GranularPermissionsMatrix
                value={pGranular}
                onChange={(nextGranular) => {
                  setPGranular(nextGranular);
                  setPFlags((prev) => syncLegacyFromGranular(nextGranular, prev));
                }}
              />

              <div className="space-y-2 border-t border-[#E0E4EC] dark:border-[#22314D] pt-3">
                <div className="text-xs font-bold uppercase tracking-wider text-[#4B5A73] dark:text-[#B3BFD3]">
                  Atalhos de compatibilidade do portal
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {PORTAL_PERMISSION_LIST.map(([key, label]) => (
                    <label key={key} className="flex items-center gap-2 text-xs font-semibold cursor-pointer">
                      <input
                        type="checkbox"
                        checked={Boolean(pFlags[key])}
                        onChange={(e) => setPFlags((prev) => ({ ...prev, [key]: e.target.checked }))}
                        className="h-4 w-4 accent-[#0B1F40]"
                      />
                      <span>{label}</span>
                    </label>
                  ))}
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setPermClient(null)}
                  className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] px-4 py-2 text-sm font-bold cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="rounded-xl bg-[#0B1F40] dark:bg-[#D4A437] text-white dark:text-[#1A1305] px-4 py-2 text-sm font-bold cursor-pointer"
                >
                  Salvar permissões
                </button>
              </div>
            </form>
          )}
        </div>
      </Modal>

      {/* Review Portal Request Modal */}
      <Modal
        open={Boolean(reviewReq)}
        title={`Revisar acesso — ${reviewReq?.empresa || ''}`}
        onClose={() => setReviewReq(null)}
      >
        <form onSubmit={handleSaveReview} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
              Decisão
              <select
                value={rStatus}
                onChange={(e) => setRStatus(e.target.value as 'pendente' | 'aprovado' | 'bloqueado')}
                className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal"
              >
                <option value="pendente">Pendente</option>
                <option value="aprovado">Aprovar e liberar portal</option>
                <option value="bloqueado">Bloquear acesso</option>
              </select>
            </label>
            <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
              Vincular ao cliente
              <select
                value={rClientId}
                onChange={(e) => setRClientId(e.target.value)}
                className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal"
              >
                <option value="__new__">Criar novo cliente automaticamente</option>
                {state.c.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.nome}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className="space-y-2 border-t border-[#E0E4EC] dark:border-[#22314D] pt-3">
            <div className="text-xs font-bold uppercase tracking-wider text-[#4B5A73] dark:text-[#B3BFD3]">
              Permissões atribuídas
            </div>
            {PORTAL_PERMISSION_LIST.map(([key, label]) => (
              <label key={key} className="flex items-center gap-2.5 text-sm cursor-pointer">
                <input
                  type="checkbox"
                  checked={Boolean(rPerms[key])}
                  onChange={(e) => setRPerms((prev) => ({ ...prev, [key]: e.target.checked }))}
                  className="h-4 w-4 accent-[#0B1F40]"
                />
                <span>{label}</span>
              </label>
            ))}
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setReviewReq(null)}
              className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] px-4 py-2 text-sm font-bold cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              className="rounded-xl bg-[#0B1F40] dark:bg-[#D4A437] text-white dark:text-[#1A1305] px-4 py-2 text-sm font-bold cursor-pointer"
            >
              Confirmar decisão
            </button>
          </div>
        </form>
      </Modal>

      {/* New Portal Request Modal */}
      <Modal
        open={newReqModalOpen}
        title="Registrar acesso ao portal"
        onClose={() => setNewReqModalOpen(false)}
      >
        <form onSubmit={handleCreateRequest} className="space-y-3.5">
          <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
            Nome do responsável *
            <input
              required
              value={nrNome}
              onChange={(e) => setNrNome(e.target.value)}
              className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal"
            />
          </label>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <TypedDocumentInput
              label="CPF do responsável"
              docType="cpf"
              allowedTypes={['cpf']}
              value={nrDoc}
              onChange={setNrDoc}
            />
            <TypedPhoneInput
              label="Telefone"
              phoneKind={nrPhoneKind}
              onPhoneKindChange={setNrPhoneKind}
              value={nrTel}
              onChange={setNrTel}
            />
          </div>
          <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
            E-mail
            <input
              type="email"
              value={nrEmail}
              onChange={(e) => setNrEmail(e.target.value)}
              className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal"
            />
          </label>
          <TypedDocumentInput
            label={nrEmpDocType === 'cnpj' ? 'CNPJ da empresa' : 'CPF do titular'}
            docType={nrEmpDocType}
            onDocTypeChange={(next) => {
              if (next === 'cnpj' || next === 'cpf') setNrEmpDocType(next);
            }}
            allowedTypes={['cnpj', 'cpf']}
            value={nrEmpresaDoc}
            onChange={setNrEmpresaDoc}
            onLookupRfb={() => void handleLookupPortalReqRfb()}
            lookupLoading={nrRfbLoading}
            lookupLabel="Consultar RFB"
          />
          <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
            Empresa / Razão social *
            <input
              required
              value={nrEmpresa}
              onChange={(e) => setNrEmpresa(e.target.value)}
              className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal"
            />
          </label>
          <AddressFields
            value={nrAddress}
            onChange={setNrAddress}
            compact
            title="Endereço da empresa (opcional)"
          />
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setNewReqModalOpen(false)}
              className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] px-4 py-2 text-sm font-bold cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              className="rounded-xl bg-gradient-to-r from-[#0B1F40] via-[#0F3558] to-[#0E7A4F] text-white px-4 py-2 text-sm font-bold cursor-pointer"
            >
              Registrar solicitação
            </button>
          </div>
        </form>
      </Modal>

      {/* Shareable Client Area Link Modal */}
      <Modal
        open={Boolean(sharedPortalModal)}
        title={`Link da Área do Cliente — ${sharedPortalModal?.clientName || ''}`}
        onClose={() => setSharedPortalModal(null)}
        maxWidthClass="max-w-xl"
      >
        {sharedPortalModal && (() => {
          const waShareUrl = buildWhatsAppUrl(sharedPortalModal.clientTel, sharedPortalModal.inviteMsg);
          const mailSubject = encodeURIComponent(
            `Acesso ao Portal do Cliente — ${state.config.prest.nome || 'APEX Contabilidade'}`,
          );
          const mailBody = encodeURIComponent(sharedPortalModal.inviteMsg);
          return (
            <div className="space-y-4">
              <div className="rounded-xl border border-[#0E7A4F]/30 bg-[#0E7A4F]/5 p-3 text-xs text-[#0B1F40] dark:text-[#F1F3F8]">
                Acesso aprovado pelo contador. Envie o link exclusivo abaixo para que o cliente consulte
                contratos, guias, recibos e documentos diretamente na Área do Cliente. O atendimento ocorre de forma unificada pelo CRM APEX.
              </div>

              <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
                Link exclusivo de acesso
                <div className="mt-1 flex items-center gap-2">
                  <input
                    type="text"
                    readOnly
                    value={sharedPortalModal.url}
                    onFocus={(e) => e.currentTarget.select()}
                    className="flex-1 rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-xs font-mono-num font-normal"
                  />
                  <button
                    type="button"
                    onClick={() => handleCopyText(sharedPortalModal.url, 'Link da Área do Cliente')}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-[#0B1F40] dark:bg-[#D4A437] text-white dark:text-[#1A1305] px-3 py-2 text-xs font-bold cursor-pointer whitespace-nowrap"
                  >
                    <Copy className="h-3.5 w-3.5" />
                    Copiar link
                  </button>
                </div>
              </label>

              <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
                Mensagem pronta para envio ao cliente
                <textarea
                  rows={3}
                  readOnly
                  value={sharedPortalModal.inviteMsg}
                  className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-xs font-normal"
                />
              </label>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handleCopyText(sharedPortalModal.inviteMsg, 'Convite completo')}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-[#E0E4EC] dark:border-[#22314D] px-3 py-1.5 text-xs font-bold hover:bg-[#F1F3F9] dark:hover:bg-[#17263F] cursor-pointer"
                  >
                    <Copy className="h-3.5 w-3.5" />
                    Copiar mensagem
                  </button>
                  {waShareUrl && (
                    <a
                      href={waShareUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 rounded-xl bg-[#0E7A4F] text-white px-3 py-1.5 text-xs font-bold hover:brightness-110"
                    >
                      <MessageCircle className="h-3.5 w-3.5" />
                      Enviar no WhatsApp
                    </a>
                  )}
                  {sharedPortalModal.clientEmail && (
                    <a
                      href={`mailto:${sharedPortalModal.clientEmail}?subject=${mailSubject}&body=${mailBody}`}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-[#E0E4EC] dark:border-[#22314D] px-3 py-1.5 text-xs font-bold hover:bg-[#F1F3F9] dark:hover:bg-[#17263F]"
                    >
                      <Mail className="h-3.5 w-3.5" />
                      Enviar por E-mail
                    </a>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => {
                    const cid = sharedPortalModal.clientId;
                    setSharedPortalModal(null);
                    onOpenClientSimulator(cid);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-[#8C6A12]/40 text-[#8C6A12] dark:text-[#D4A437] px-3 py-1.5 text-xs font-bold hover:bg-[#F1F3F9] dark:hover:bg-[#17263F] cursor-pointer"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  Visualizar portal
                </button>
              </div>
            </div>
          );
        })()}
      </Modal>

      <ConfirmDeleteModal
        open={Boolean(deleteTarget)}
        description={deleteTarget?.label}
        onConfirm={() => deleteTarget?.onConfirm()}
        onCancel={() => setDeleteTarget(null)}
      />
      <UnifiedReportModal
        open={unifiedReportOpen}
        state={state}
        reportKey="cad_carteira_clientes"
        context={activeClientId ? 'escritorio_em_nome_cliente' : 'escritorio_interno'}
        targetClientId={activeClientId || ''}
        allowCompanySwitch
        actorName={actorName}
        onClose={() => setUnifiedReportOpen(false)}
        onPreviewFile={onPreviewFile}
        onUpdateState={onUpdateState}
        onNotify={onNotify}
      />
    </div>
  );
}
