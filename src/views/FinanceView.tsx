import { FormEvent, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  BellRing,
  Building2,
  Eye,
  FileText,
  Hash,
  Lock,
  Plus,
  ReceiptText,
  RefreshCw,
  Send,
  Settings2,
  ShieldCheck,
  SlidersHorizontal,
} from 'lucide-react';
import {
  EntryType,
  FinanceSubView,
  LedgerEntry,
  PartialSettlement,
  PixKeyType,
  ReceiptPayerOverride,
  AppState,
  Contract,
  StructuredAddress,
} from '../types/apex';
import {
  createEmptyAddress,
  formatStructuredAddress,
  hasStructuredAddressData,
  normalizeStructuredAddress,
  resolveAddressForEdit,
} from '../utils/address';
import {
  applyEntrySettlement,
  clampPayableAlertDays,
  clampReceivableAlertDays,
  getClientName,
  getDueSoonSummary,
  getEntryPaidAmount,
  getEntryPlanId,
  getEntryRealizedEntries,
  getEntryRemainingAmount,
  getEntryStatus,
  getPayableDueSoonInfo,
  getReceivableDueSoonInfo,
  PAYMENT_METHODS,
  removeEntrySettlement,
  roundCurrency,
  sumValues,
} from '../utils/finance';
import { getClientCode, matchesEntityCodeFilter } from '../utils/entityCodes';
import {
  FINANCE_PAYABLE_CATEGORIES,
  FINANCE_RECEIVABLE_CATEGORIES,
} from '../utils/contractDetails';
import { brl, dueDate, formatDate, monthLabel, todayIso, uid } from '../utils/format';
import {
  filterLedgerEntriesForCompany,
  isLedgerEntryInCompanyScope,
  requireCompanyScopedLedgerEntries,
} from '../utils/companyScope';
import {
  findSelfOfficeClient,
  isSelfOfficeClient,
  SELF_OFFICE_CLIENT_ID,
} from '../utils/selfOfficeClient';
import { isIntercompanyEntry } from '../utils/intercompany';
import {
  propagateIntercompanyCounterpart,
  removeOriginPortalBillForLedgerEntry,
  SYNCED_PORTAL_BILL_LEDGER_PREFIX,
  syncFinancialIntegration,
} from '../utils/receivablesSync';
import { buildApexConsolidatedFinancials } from '../utils/apexFinancialConsolidation';
import { TAX_REGIME_SHORT_LABELS } from '../utils/regimeObligations';
import { ClientDriveSyncHandler } from '../utils/googleDrive';
import {
  detectDocumentKind,
  detectPhoneKind,
  formatBrPhone,
  formatCpfOrCnpj,
} from '../utils/brDocuments';
import { VoiceFormButton } from '../components/VoiceFormButton';
import type { VoiceAppliedResult, VoiceFormContext } from '../types/voiceForm';
import { buildClientEntityRecords } from '../utils/voiceFormEngine';
import {
  buildSignatureAuditDocumentItem,
  completeDigitalSignatureRecord,
  createDigitalSignatureRequest,
  formatSignatureTimestampBr,
} from '../utils/digitalSignature';
import { resolveDocumentAccountant } from '../utils/accountants';
import { generateContractPdf } from '../utils/contractGeneratorPdf';
import { buildContractDocument, createDefaultContractFormData } from '../utils/contractTemplates';
import { generateDigitalSignatureAuditPdf } from '../utils/digitalSignaturePdf';
import { generateFinancialTitlePdf } from '../utils/pdfReceipt';
import { blobToUint8Array } from '../utils/pdfSignatureStamp';
import { storeUploadedBlob, triggerDownload } from '../utils/storage';
import {
  isPixPaymentMethod,
  normalizePixKeyType,
  resolvePixKeyForType,
} from '../utils/documentTemplates';
import { AddressFields } from '../components/AddressFields';
import { PaymentMethodField } from '../components/PaymentMethodField';
import {
  CompleteSignatureModal,
  RequestSignatureModal,
  SignatureAuditDetailModal,
  SignatureContractContext,
} from '../components/ContractDigitalSignatureModals';
import {
  DocumentSignatureCompletionPayload,
  DocumentSignerModal,
  DocumentSignerTarget,
} from '../components/DocumentSignerModal';
import { PlansAndContractsWorkspace } from '../components/PlansAndContractsWorkspace';
import { persistA3PlacementInState } from '../utils/a3PlacementCoords';
import { TypedDocumentInput, TypedPhoneInput } from '../components/MaskedInputs';
import { PreviewTarget } from '../components/FilePreviewModal';
import { FinancialSendModal, FinancialSendPayload } from '../components/FinancialSendModal';
import { ConfirmDeleteModal, Modal } from '../components/Modal';
import { KpiCard, StatusLabel } from '../components/StatusBadge';
import { useConfirmAction } from '../components/ConfirmDialogContext';
import { DocumentSigningOptionsPanel } from '../components/DocumentSigningOptionsPanel';
import {
  SettlementConfirmationStep,
  SettlementReceiptModal,
} from '../components/SettlementReceiptModal';
import {
  DocumentSigningSelection,
} from '../utils/documentSignaturePipeline';
import { useSigningUser } from '../contexts/SigningUserContext';
import { resolveDocumentManualSignature } from '../utils/userManualSignature';
import {
  buildSettlementReceiptContextFromLedger,
  generateSettlementReceiptPdf,
  resolveNextOfficeReceiptNumber,
  SettlementReceiptContext,
} from '../utils/settlementReceipt';
import { UnifiedReportModal } from '../components/UnifiedReportModal';
import { MasterFinancialReconciliationPanel } from '../components/MasterFinancialReconciliationPanel';

interface FinanceViewProps {
  state: AppState;
  subView: FinanceSubView;
  activeClientId?: string;
  actorName?: string;
  onSelectActiveClient?: (clientId: string) => void;
  onClearActiveClient?: () => void;
  canDelete: boolean;
  filterContractId: string | null;
  onClearContractFilter: () => void;
  onSelectContractParcels: (contractId: string) => void;
  onOpenClientContracts?: (clientId: string) => void;
  onOpenClientArea?: (clientId: string) => void;
  onSyncFileToClientDrive?: ClientDriveSyncHandler;
  onOpenSettings?: () => void;
  onUpdateState: (updater: (prev: AppState) => AppState, auditAction?: string) => void;
  onPreviewFile?: (target: PreviewTarget) => void;
  onNotify: (msg: string, isOk?: boolean) => void;
}

export function FinanceView({
  state,
  subView,
  activeClientId = '',
  actorName,
  onSelectActiveClient,
  onClearActiveClient,
  canDelete,
  filterContractId,
  onClearContractFilter,
  onSelectContractParcels,
  onOpenClientContracts,
  onOpenClientArea,
  onSyncFileToClientDrive,
  onOpenSettings,
  onUpdateState,
  onPreviewFile,
  onNotify,
}: FinanceViewProps) {
  const { confirmAction } = useConfirmAction();
  const { currentUser: signingUser, isInternalOfficeUser } = useSigningUser();
  const today = todayIso();
  const effectiveActorName =
    actorName?.trim() || state.config.prest.contador || state.config.prest.nome || 'Equipe APEX';

  // Ledger filters
  const [searchQ, setSearchQ] = useState('');
  const [codeFilter, setCodeFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [personFilter, setPersonFilter] = useState('');
  const [scopeFilter, setScopeFilter] = useState<'' | 'external' | 'internal'>('');

  useEffect(() => {
    setPersonFilter('');
    setScopeFilter('');
  }, [activeClientId, subView]);
  const [sortBy, setSortBy] = useState('venc');
  const [showMoreFilters, setShowMoreFilters] = useState(false);
  const [dateField, setDateField] = useState<'venc' | 'pago'>('venc');
  const [unifiedReportKey, setUnifiedReportKey] = useState<string | null>(null);
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [valMin, setValMin] = useState('');
  const [valMax, setValMax] = useState('');
  const [planFilter, setPlanFilter] = useState('');
  const [methodFilter, setMethodFilter] = useState('');

  // Modals
  const [requestSigContract, setRequestSigContract] = useState<Contract | null>(null);
  const [completeSigContract, setCompleteSigContract] = useState<Contract | null>(null);
  const [certSigModal, setCertSigModal] = useState<{
    contract: Contract;
    target: DocumentSignerTarget;
  } | null>(null);
  const [auditSigContract, setAuditSigContract] = useState<Contract | null>(null);
  const [sigBusy, setSigBusy] = useState(false);

  const [entryModal, setEntryModal] = useState<{ open: boolean; tipo: EntryType; editing?: LedgerEntry }>({
    open: false,
    tipo: 'r',
  });
  const [settleEntry, setSettleEntry] = useState<LedgerEntry | null>(null);
  const [historyEntryId, setHistoryEntryId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<{ label: string; onConfirm: () => void } | null>(null);
  const [sendModalPayload, setSendModalPayload] = useState<FinancialSendPayload | null>(null);

  // Form states for entry modal
  const [fDesc, setFDesc] = useState('');
  const [fSelectedClientId, setFSelectedClientId] = useState('');
  const [fAvulsoNome, setFAvulsoNome] = useState('');
  const [fAvulsoDocType, setFAvulsoDocType] = useState<'cnpj' | 'cpf'>('cpf');
  const [fAvulsoDoc, setFAvulsoDoc] = useState('');
  const [fAvulsoPhoneKind, setFAvulsoPhoneKind] = useState<'celular' | 'fixo'>('celular');
  const [fAvulsoTel, setFAvulsoTel] = useState('');
  const [fAvulsoEmail, setFAvulsoEmail] = useState('');
  const [fAvulsoAddr, setFAvulsoAddr] = useState<StructuredAddress>(createEmptyAddress);
  const [fSelectedSupplierId, setFSelectedSupplierId] = useState('');
  const [fForn, setFForn] = useState('');
  const [fFornDocType, setFFornDocType] = useState<'cnpj' | 'cpf'>('cnpj');
  const [fFornDoc, setFFornDoc] = useState('');
  const [fFornPhoneKind, setFFornPhoneKind] = useState<'celular' | 'fixo'>('celular');
  const [fFornTel, setFFornTel] = useState('');
  const [fFornEmail, setFFornEmail] = useState('');
  const [fFornAddr, setFFornAddr] = useState<StructuredAddress>(createEmptyAddress);
  const [fCategoria, setFCategoria] = useState('');
  const [fForma, setFForma] = useState<string>(PAYMENT_METHODS[0]);
  const [fPixTipo, setFPixTipo] = useState<PixKeyType>(() =>
    normalizePixKeyType(state.config.prest.pixTipo || 'cnpj'),
  );
  const [fPixChave, setFPixChave] = useState('');
  const [fDocRef, setFDocRef] = useState('');
  const [fCompetencia, setFCompetencia] = useState(today.slice(0, 7));
  const [fCentroCusto, setFCentroCusto] = useState('');
  const [fObs, setFObs] = useState('');
  const [fValor, setFValor] = useState('');
  const [fVenc, setFVenc] = useState(today);
  const [fRepeat, setFRepeat] = useState('1');
  const [fAlreadySettled, setFAlreadySettled] = useState(false);
  const [fSettledDate, setFSettledDate] = useState(today);

  // Form states for settle modal
  const [sValor, setSValor] = useState('');
  const [sDate, setSDate] = useState(today);
  const [sMethod, setSMethod] = useState(PAYMENT_METHODS[0]);
  const [sNotes, setSNotes] = useState('');
  const [sGenerateReceipt, setSGenerateReceipt] = useState(true);
  const [sConfirmStep, setSConfirmStep] = useState(false);
  const [sSigningSelection, setSSigningSelection] = useState<DocumentSigningSelection>({
    useManualSignature: false,
    useDigitalCertificate: false,
    certificateId: '',
  });
  const [receiptModalState, setReceiptModalState] = useState<{
    context: SettlementReceiptContext;
    justSettled: boolean;
    initialSelection?: DocumentSigningSelection;
  } | null>(null);

  const sumRemaining = (entries: LedgerEntry[]) =>
    sumValues(entries.map((l) => ({ valor: getEntryRemainingAmount(l) })));

  const selfOfficeClient = useMemo(
    () => findSelfOfficeClient(state.c || []) || null,
    [state.c],
  );
  const activeClientObj = activeClientId
    ? state.c.find((c) => c.id === activeClientId) || null
    : null;
  const isSelfOfficeSelected = Boolean(activeClientObj && isSelfOfficeClient(activeClientObj));
  const isApexConsolidatedScope = !activeClientObj || isSelfOfficeSelected;
  // Effective company owner for Contas a Pagar: defaults to APEX Inteligência Empresarial Ltda.
  // when no specific external client is selected, ensuring all office expenses stay linked to APEX.
  const effectivePayableOwner =
    subView === 'pagar' ? activeClientObj || selfOfficeClient : activeClientObj;
  const effectivePayableOwnerId = effectivePayableOwner?.id || '';

  // Contas a Receber shows the full APEX portfolio (all client companies paying APEX) when no specific
  // external client is selected or when APEX itself is selected. External clients remain strictly isolated.
  const isApexReceivablesPortfolio = subView === 'receber' && isApexConsolidatedScope;
  const isStrictSingleCompanyMode =
    subView === 'pagar' || (subView === 'receber' && Boolean(activeClientObj) && !isSelfOfficeSelected);
  const requiresCompanyGate = subView === 'pagar' && !effectivePayableOwner;

  const scopedEntries = isStrictSingleCompanyMode
    ? requireCompanyScopedLedgerEntries(
        state.l,
        state.c,
        subView === 'pagar' ? effectivePayableOwnerId : activeClientId,
      )
    : filterLedgerEntriesForCompany(state.l, state.c, activeClientId);

  const apexConsolidated = useMemo(
    () =>
      isApexConsolidatedScope
        ? buildApexConsolidatedFinancials(state, { period: 'mes', refToday: today })
        : null,
    [isApexConsolidatedScope, state, today],
  );

  // Detect and safely auto-sync financial integration (contracts, legacy links, APEX intercompany mirror, Portal APEX, Livro Caixa)
  const pendingIntegrationSync = useMemo(
    () => syncFinancialIntegration(state, today),
    [
      state.c,
      state.m,
      state.l,
      state.bookkeepingEntries,
      state.clientFinancialBills,
      state.config.prest,
      today,
    ],
  );
  const lastAutoSyncSignatureRef = useRef('');

  useEffect(() => {
    if ((subView !== 'receber' && subView !== 'pagar') || !pendingIntegrationSync.changed) return;
    const signature = `${today.slice(0, 7)}:${pendingIntegrationSync.addedContractCount}:${pendingIntegrationSync.mirroredIntercompanyCount}:${pendingIntegrationSync.recoveredLegacyCount}:${pendingIntegrationSync.syncedCashFlowCount}:${pendingIntegrationSync.syncedPortalBillsCount}`;
    if (lastAutoSyncSignatureRef.current === signature) return;
    lastAutoSyncSignatureRef.current = signature;

    onUpdateState(
      (prev) => {
        const res = syncFinancialIntegration(prev, today);
        if (!res.changed) return prev;
        return {
          ...prev,
          l: res.nextLedger,
          bookkeepingEntries: res.nextBookkeepingEntries,
          clientFinancialBills: res.nextClientFinancialBills,
        };
      },
      pendingIntegrationSync.addedContractCount > 0
        ? `Sincronizou automaticamente ${pendingIntegrationSync.addedContractCount} mensalidade(s) em Contas a Receber (${brl(pendingIntegrationSync.addedContractTotal)})`
        : undefined,
    );
  }, [subView, today, pendingIntegrationSync, onUpdateState]);

  const handleManualSyncContractReceivables = () => {
    const preview = syncFinancialIntegration(state, today);
    if (!preview.changed) {
      onNotify(
        'Financeiro sincronizado: todas as mensalidades, cobranças de clientes e operações internas já estão atualizadas.',
        true,
      );
      return;
    }
    onUpdateState(
      (prev) => {
        const res = syncFinancialIntegration(prev, today);
        if (!res.changed) return prev;
        return {
          ...prev,
          l: res.nextLedger,
          bookkeepingEntries: res.nextBookkeepingEntries,
          clientFinancialBills: res.nextClientFinancialBills,
        };
      },
      `Sincronizou financeiro (${preview.addedContractCount} mensalidade(s), ${preview.mirroredIntercompanyCount} operação(ões) interna(s), ${preview.syncedCashFlowCount} lançamento(s) no Livro Caixa)`,
    );
    const parts: string[] = [];
    if (preview.addedContractCount > 0) {
      parts.push(`${preview.addedContractCount} mensalidade(s) (${brl(preview.addedContractTotal)})`);
    }
    if (preview.mirroredIntercompanyCount > 0) {
      parts.push(`${preview.mirroredIntercompanyCount} operação(ões) interna(s) APEX espelhada(s)`);
    }
    if (preview.recoveredLegacyCount > 0) {
      parts.push(`${preview.recoveredLegacyCount} registro(s) histórico(s) normalizado(s)`);
    }
    if (preview.syncedCashFlowCount > 0) {
      parts.push(`${preview.syncedCashFlowCount} recebimento(s) integrado(s) ao Livro Caixa`);
    }
    onNotify(
      `Financeiro atualizado: ${parts.join(' · ') || 'dados reconciliados sem duplicidades'}.`,
      true,
    );
  };

  const currentMonth = today.slice(0, 7);
  const openEntries = scopedEntries.filter((l) => getEntryRemainingAmount(l) > 0);
  const allOpenR = openEntries.filter((l) => l.tipo === 'r');
  // In APEX portfolio mode, consolidated KPI cards highlight external client receivables separately
  // from APEX internal intercompany charges so consolidated office revenue is never double-counted.
  const openR = isApexReceivablesPortfolio
    ? allOpenR.filter((l) => !isIntercompanyEntry(l, state.c))
    : allOpenR;
  const openIntercompanyR = isApexReceivablesPortfolio
    ? allOpenR.filter((l) => isIntercompanyEntry(l, state.c))
    : [];
  const openP = openEntries.filter((l) => l.tipo === 'p');
  const overdueR = openR.filter((l) => l.venc < today);
  const overdueP = openP.filter((l) => l.venc < today);
  const receivedMonth = sumValues(
    scopedEntries
      .filter((l) => l.tipo === 'r' && (!isApexReceivablesPortfolio || !isIntercompanyEntry(l, state.c)))
      .flatMap((l) => getEntryRealizedEntries(l).filter((b) => b.data.startsWith(currentMonth))),
  );
  const receivedIntercompanyMonth = isApexReceivablesPortfolio
    ? sumValues(
        scopedEntries
          .filter((l) => l.tipo === 'r' && isIntercompanyEntry(l, state.c))
          .flatMap((l) => getEntryRealizedEntries(l).filter((b) => b.data.startsWith(currentMonth))),
      )
    : 0;
  const paidMonth = sumValues(
    scopedEntries
      .filter((l) => l.tipo === 'p')
      .flatMap((l) => getEntryRealizedEntries(l).filter((b) => b.data.startsWith(currentMonth))),
  );
  const historyEntry = historyEntryId
    ? scopedEntries.find((l) => l.id === historyEntryId) || null
    : null;

  const entryVoiceContext = useMemo<VoiceFormContext>(() => {
    const isReceivable = entryModal.tipo === 'r';
    const categories = isReceivable
      ? FINANCE_RECEIVABLE_CATEGORIES
      : FINANCE_PAYABLE_CATEGORIES;

    return {
      moduleId: isReceivable ? 'financeiro_receber' : 'financeiro_pagar',
      moduleTitle: isReceivable ? 'Financeiro — Contas a Receber' : 'Financeiro — Contas a Pagar',
      operationLabel: entryModal.editing
        ? `Edição de ${isReceivable ? 'conta a receber' : 'conta a pagar'}`
        : `Novo lançamento (${isReceivable ? 'conta a receber' : 'conta a pagar'})`,
      purpose: `Preencher um lançamento financeiro de ${isReceivable ? 'conta a receber' : 'conta a pagar'} com descrição, valor, vencimento, forma de pagamento e categoria.`,
      todayIso: today,
      fields: [
        ...(!activeClientObj
          ? [
              {
                key: 'clientId',
                label: 'Empresa / Cliente cadastrado',
                type: 'entity_ref' as const,
                entityGroup: 'clients',
              },
            ]
          : []),
        {
          key: 'desc',
          label: 'Descrição do lançamento',
          type: 'text',
          required: true,
        },
        {
          key: 'valor',
          label: 'Valor (R$)',
          type: 'currency',
          required: true,
        },
        {
          key: 'venc',
          label: 'Data de vencimento',
          type: 'date',
          required: true,
        },
        {
          key: 'forma',
          label: 'Forma de pagamento',
          type: 'select',
          options: PAYMENT_METHODS.map((m) => ({ value: m, label: m })),
        },
        {
          key: 'categoria',
          label: 'Categoria financeira',
          type: 'select',
          options: categories.map((c) => ({ value: c, label: c })),
        },
        ...(isReceivable
          ? [
              { key: 'avulsoNome', label: 'Nome do pagador / cliente avulso', type: 'text' as const },
              { key: 'avulsoDoc', label: 'CPF/CNPJ do pagador avulso', type: 'cpf_cnpj' as const },
            ]
          : [
              { key: 'forn', label: 'Fornecedor / Favorecido', type: 'text' as const },
              { key: 'fornDoc', label: 'CNPJ/CPF do fornecedor', type: 'cpf_cnpj' as const },
            ]),
        { key: 'competencia', label: 'Competência (AAAA-MM)', type: 'month' },
        { key: 'docRef', label: 'Documento / NF de referência', type: 'text' },
        { key: 'centroCusto', label: 'Centro de custo', type: 'text' },
        {
          key: 'alreadySettled',
          label: isReceivable ? 'Já recebido?' : 'Já pago?',
          type: 'boolean',
        },
        { key: 'obs', label: 'Observações', type: 'textarea' },
      ],
      currentValues: {
        clientId: activeClientObj?.id || fSelectedClientId,
        desc: fDesc,
        valor: fValor,
        venc: fVenc,
        forma: fForma,
        categoria: fCategoria,
        avulsoNome: fAvulsoNome,
        avulsoDoc: fAvulsoDoc,
        forn: fForn,
        fornDoc: fFornDoc,
        competencia: fCompetencia,
        docRef: fDocRef,
        centroCusto: fCentroCusto,
        alreadySettled: fAlreadySettled,
        obs: fObs,
      },
      entities: activeClientObj
        ? undefined
        : {
            clients: buildClientEntityRecords(state.c),
          },
    };
  }, [
    entryModal.tipo,
    entryModal.editing,
    today,
    activeClientObj,
    fSelectedClientId,
    fDesc,
    fValor,
    fVenc,
    fForma,
    fCategoria,
    fAvulsoNome,
    fAvulsoDoc,
    fForn,
    fFornDoc,
    fCompetencia,
    fDocRef,
    fCentroCusto,
    fAlreadySettled,
    fObs,
    state.c,
  ]);

  const handleApplyEntryVoice = (result: VoiceAppliedResult) => {
    const v = result.nextValues;
    const applied = new Set(result.appliedKeys);

    if (!activeClientObj && applied.has('clientId')) {
      handleSelectRegisteredClientForEntry(String(v.clientId || ''));
    }
    if (applied.has('desc')) setFDesc(String(v.desc || ''));
    if (applied.has('valor')) setFValor(String(v.valor ?? ''));
    if (applied.has('venc')) setFVenc(String(v.venc || today));
    if (applied.has('forma') && v.forma) setFForma(String(v.forma));
    if (applied.has('categoria')) setFCategoria(String(v.categoria || ''));
    if (applied.has('avulsoNome')) setFAvulsoNome(String(v.avulsoNome || ''));
    if (applied.has('avulsoDoc')) {
      const doc = String(v.avulsoDoc || '');
      if (doc) {
        setFAvulsoDocType(detectDocumentKind(doc, 'cpf'));
        setFAvulsoDoc(formatCpfOrCnpj(doc));
      } else {
        setFAvulsoDoc('');
      }
    }
    if (applied.has('forn')) setFForn(String(v.forn || ''));
    if (applied.has('fornDoc')) {
      const doc = String(v.fornDoc || '');
      if (doc) {
        setFFornDocType(detectDocumentKind(doc, 'cnpj'));
        setFFornDoc(formatCpfOrCnpj(doc));
      } else {
        setFFornDoc('');
      }
    }
    if (applied.has('competencia')) setFCompetencia(String(v.competencia || ''));
    if (applied.has('docRef')) setFDocRef(String(v.docRef || ''));
    if (applied.has('centroCusto')) setFCentroCusto(String(v.centroCusto || ''));
    if (applied.has('alreadySettled') && typeof v.alreadySettled === 'boolean') {
      setFAlreadySettled(v.alreadySettled);
      if (v.alreadySettled && !fSettledDate) setFSettledDate(today);
    }
    if (applied.has('obs')) setFObs(String(v.obs || ''));
  };

  const handleSelectRegisteredClientForEntry = (clientId: string) => {
    setFSelectedClientId(clientId);
    if (!clientId) return;
    const picked = state.c.find((c) => c.id === clientId);
    if (!picked) return;
    const docKind = detectDocumentKind(picked.doc, 'cnpj');
    const formattedDoc = picked.doc ? formatCpfOrCnpj(picked.doc) : '';
    const phoneKind = detectPhoneKind(picked.tel);
    const formattedTel = picked.tel ? formatBrPhone(picked.tel, phoneKind) : '';

    if (entryModal.tipo === 'r') {
      setFAvulsoNome(picked.nome);
      setFAvulsoDocType(docKind);
      setFAvulsoDoc(formattedDoc);
      setFAvulsoPhoneKind(phoneKind);
      setFAvulsoTel(formattedTel);
      setFAvulsoEmail(picked.email || '');
      setFAvulsoAddr(resolveAddressForEdit(picked.enderecoDetalhado, picked.end));
    } else {
      setFForn(picked.nome);
      setFFornDocType(docKind);
      setFFornDoc(formattedDoc);
      setFFornPhoneKind(phoneKind);
      setFFornTel(formattedTel);
      setFFornEmail(picked.email || '');
      setFFornAddr(resolveAddressForEdit(picked.enderecoDetalhado, picked.end));
    }
  };

  const openEntryDialog = (tipo: EntryType, editing?: LedgerEntry) => {
    const canOpenInApexPortfolio = tipo === 'r' && isApexReceivablesPortfolio;
    const targetOwnerObj = tipo === 'p' ? effectivePayableOwner : activeClientObj;
    if (!targetOwnerObj && !canOpenInApexPortfolio) {
      onNotify('Selecione uma empresa individual antes de cadastrar uma nova conta.');
      return;
    }
    if (
      editing &&
      targetOwnerObj &&
      !isLedgerEntryInCompanyScope(editing, state.c, targetOwnerObj.id)
    ) {
      onNotify('Este lançamento não pertence à empresa selecionada.');
      return;
    }
    const defaultCategories =
      tipo === 'r' ? FINANCE_RECEIVABLE_CATEGORIES : FINANCE_PAYABLE_CATEGORIES;
    setFDesc(editing?.desc || '');
    setFSelectedClientId(
      tipo === 'p'
        ? editing?.fornClientId || ''
        : editing?.cli || (activeClientObj && !isSelfOfficeSelected ? activeClientObj.id : ''),
    );
    setFAvulsoNome(editing?.avulsoPagador?.nome || '');
    setFAvulsoDocType(detectDocumentKind(editing?.avulsoPagador?.doc, 'cpf'));
    setFAvulsoDoc(editing?.avulsoPagador?.doc ? formatCpfOrCnpj(editing.avulsoPagador.doc) : '');
    const pk = detectPhoneKind(editing?.avulsoPagador?.tel);
    setFAvulsoPhoneKind(pk);
    setFAvulsoTel(editing?.avulsoPagador?.tel ? formatBrPhone(editing.avulsoPagador.tel, pk) : '');
    setFAvulsoEmail(editing?.avulsoPagador?.email || '');
    setFAvulsoAddr(
      resolveAddressForEdit(editing?.avulsoPagador?.enderecoDetalhado, editing?.avulsoPagador?.end),
    );
    setFForn(editing?.forn || '');
    setFFornDocType(detectDocumentKind(editing?.fornDoc, 'cnpj'));
    setFFornDoc(editing?.fornDoc ? formatCpfOrCnpj(editing.fornDoc) : '');
    const fpk = detectPhoneKind(editing?.fornTel);
    setFFornPhoneKind(fpk);
    setFSelectedSupplierId(editing?.supplierId || '');
    setFFornTel(editing?.fornTel ? formatBrPhone(editing.fornTel, fpk) : '');
    setFFornEmail(editing?.fornEmail || '');
    setFFornAddr(resolveAddressForEdit(editing?.fornEnderecoDetalhado, editing?.fornEnd));
    setFCategoria(editing?.categoria || defaultCategories[0]);
    setFForma(editing?.forma || PAYMENT_METHODS[0]);
    const pixSource = activeClientObj || state.config.prest;
    const defaultPixType = normalizePixKeyType(editing?.pixTipo || pixSource.pixTipo || 'cnpj');
    setFPixTipo(defaultPixType);
    setFPixChave(editing?.pixChave ?? resolvePixKeyForType(defaultPixType, pixSource).value);
    setFDocRef(editing?.documentoRef || '');
    setFCompetencia(editing?.competencia || (editing?.venc || today).slice(0, 7));
    setFCentroCusto(editing?.centroCusto || '');
    setFObs(editing?.observacoes || '');
    setFValor(editing ? String(editing.valor) : '');
    setFVenc(editing?.venc || today);
    setFRepeat('1');
    setFAlreadySettled(false);
    setFSettledDate(today);
    setEntryModal({ open: true, tipo, editing });
  };

  const handleSaveEntry = async (e: FormEvent) => {
    e.preventDefault();
    const isApexPortfolioReceivable = entryModal.tipo === 'r' && isApexReceivablesPortfolio;
    const targetOwnerObj = entryModal.tipo === 'p' ? effectivePayableOwner : activeClientObj;
    if (!targetOwnerObj && !isApexPortfolioReceivable) {
      onNotify('Selecione uma empresa individual para salvar esta conta.');
      return;
    }
    const lockedCompanyId = isApexPortfolioReceivable
      ? fSelectedClientId || ''
      : targetOwnerObj?.id || '';
    const entryOwnerCompanyId = isApexPortfolioReceivable
      ? selfOfficeClient?.id || SELF_OFFICE_CLIENT_ID
      : targetOwnerObj?.id || selfOfficeClient?.id || SELF_OFFICE_CLIENT_ID;
    const resolvedOwnerLabel =
      (lockedCompanyId ? getClientName(state.c, lockedCompanyId) : '') ||
      fAvulsoNome.trim() ||
      targetOwnerObj?.nome ||
      state.config.prest.nome ||
      'APEX';
    const numericVal = roundCurrency(Number(fValor));
    if (!fDesc.trim() || !numericVal || numericVal <= 0) return;

    const normEntryAddr = normalizeStructuredAddress(fAvulsoAddr);
    const hasEntryAddr = hasStructuredAddressData(normEntryAddr);
    const avulsoOverride: ReceiptPayerOverride | undefined =
      entryModal.tipo === 'r' && fAvulsoNome.trim()
        ? {
            nome: fAvulsoNome.trim(),
            doc: fAvulsoDoc.trim() || undefined,
            tel: fAvulsoTel.trim() || undefined,
            email: fAvulsoEmail.trim() || undefined,
            ...(hasEntryAddr
              ? {
                  end: formatStructuredAddress(normEntryAddr),
                  enderecoDetalhado: normEntryAddr,
                }
              : {}),
          }
        : undefined;

    const normFornAddr = normalizeStructuredAddress(fFornAddr);
    const hasFornAddr = hasStructuredAddressData(normFornAddr);
    const resolvedPixTipo = isPixPaymentMethod(fForma) ? fPixTipo : undefined;
    const resolvedPixChave = isPixPaymentMethod(fForma) ? fPixChave.trim() || undefined : undefined;

    const commonMeta = {
      categoria: fCategoria.trim() || undefined,
      forma: fForma || undefined,
      pixTipo: resolvedPixTipo,
      pixChave: resolvedPixChave,
      documentoRef: fDocRef.trim() || undefined,
      competencia: fCompetencia.trim() || undefined,
      centroCusto: fCentroCusto.trim() || undefined,
      observacoes: fObs.trim() || undefined,
    };

    const payableMeta =
      entryModal.tipo === 'p'
        ? {
            forn: fForn.trim(),
            supplierId: fSelectedSupplierId || undefined,
            fornClientId: fSelectedClientId || undefined,
            fornDoc: fFornDoc.trim() || undefined,
            fornTel: fFornTel.trim() || undefined,
            fornEmail: fFornEmail.trim() || undefined,
            fornEnd: hasFornAddr ? formatStructuredAddress(normFornAddr) : undefined,
            fornEnderecoDetalhado: hasFornAddr ? normFornAddr : undefined,
          }
        : {
            forn: '',
            supplierId: undefined,
            fornClientId: undefined,
            fornDoc: undefined,
            fornTel: undefined,
            fornEmail: undefined,
            fornEnd: undefined,
            fornEnderecoDetalhado: undefined,
          };

    const editing = entryModal.editing;
    if (editing) {
      if (
        isStrictSingleCompanyMode &&
        activeClientObj &&
        !isLedgerEntryInCompanyScope(editing, state.c, activeClientObj.id)
      ) {
        onNotify('Acesso negado: este título pertence a outra empresa.');
        return;
      }
      const paidAlready = getEntryPaidAmount(editing);
      if (paidAlready > 0 && numericVal < paidAlready) {
        onNotify(`O valor total não pode ser menor que o valor já baixado (${brl(paidAlready)}).`);
        return;
      }
      const realized = getEntryRealizedEntries(editing);
      const latestDate = [...realized].map((b) => b.data).sort().pop() || null;
      const targetOwnerClient = lockedCompanyId
        ? state.c.find((c) => c.id === lockedCompanyId)
        : undefined;
      const isInternalOp =
        editing.operacaoInterna ||
        (entryModal.tipo === 'r' && Boolean(targetOwnerClient && isSelfOfficeClient(targetOwnerClient)));

      onUpdateState(
        (prev) => {
          let editedUpdated: LedgerEntry | null = null;
          const mapped = prev.l.map((item) => {
            if (item.id !== editing.id) return item;
            editedUpdated = {
              ...item,
              ...commonMeta,
              ...payableMeta,
              desc: fDesc.trim(),
              valor: numericVal,
              venc: fVenc,
              ownerCompanyId: item.ownerCompanyId || entryOwnerCompanyId,
              cli: lockedCompanyId,
              avulsoPagador: entryModal.tipo === 'r' ? avulsoOverride : undefined,
              pago: paidAlready > 0 && numericVal <= paidAlready ? latestDate : null,
              ...(isInternalOp ? { operacaoInterna: true } : {}),
            };
            return editedUpdated;
          });
          return {
            ...prev,
            l: editedUpdated ? propagateIntercompanyCounterpart(mapped, editedUpdated) : mapped,
          };
        },
        `Editou lançamento "${fDesc.trim()}" (${resolvedOwnerLabel})`,
      );
      onNotify('Lançamento atualizado.', true);
    } else {
      const count = Number(fRepeat) || 1;
      if (fAlreadySettled && count === 1) {
        const confirmedImmediate = await confirmAction({
          title: 'Deseja confirmar a baixa imediata?',
          description: `Deseja confirmar o lançamento "${fDesc.trim()}" já baixado (${entryModal.tipo === 'r' ? 'recebido' : 'pago'}) em ${formatDate(fSettledDate || today)}?`,
          amount: numericVal,
          warningNote:
            'Nenhuma conta é baixada sem sua confirmação. Após confirmar, você poderá gerar, assinar e visualizar o recibo.',
          confirmLabel: 'Sim, salvar e baixar',
          cancelLabel: 'Cancelar',
          tone: 'warning',
        });
        if (!confirmedImmediate) return;
      }

      const [y, m, dd] = fVenc.split('-').map(Number);
      const targetOwnerClient = lockedCompanyId
        ? state.c.find((c) => c.id === lockedCompanyId)
        : undefined;
      const isInternalOp =
        entryModal.tipo === 'r' && Boolean(targetOwnerClient && isSelfOfficeClient(targetOwnerClient));
      const created: LedgerEntry[] = [];
      let assignedReceiptNo: string | undefined;
      let nextRnValue: number | undefined;
      if (fAlreadySettled && count === 1) {
        const seq = resolveNextOfficeReceiptNumber(state, fSettledDate || today);
        assignedReceiptNo = seq.numero;
        nextRnValue = seq.nextRn;
      }
      for (let i = 0; i < count; i++) {
        const vencIso = dueDate(y, m - 1 + i, dd);
        const baseEntry: LedgerEntry = {
          id: uid(),
          tipo: entryModal.tipo,
          desc: count > 1 ? `${fDesc.trim()} (${i + 1}/${count})` : fDesc.trim(),
          valor: numericVal,
          venc: vencIso,
          pago: null,
          ownerCompanyId: entryOwnerCompanyId,
          cli: lockedCompanyId,
          ...commonMeta,
          competencia: count > 1 ? vencIso.slice(0, 7) : commonMeta.competencia,
          ...(avulsoOverride ? { avulsoPagador: avulsoOverride } : {}),
          ...(isInternalOp ? { operacaoInterna: true } : {}),
          ...payableMeta,
        };
        if (fAlreadySettled && count === 1) {
          created.push(
            applyEntrySettlement(baseEntry, {
              id: uid(),
              data: fSettledDate || today,
              valor: numericVal,
              forma: fForma || PAYMENT_METHODS[0],
              rnum: assignedReceiptNo,
              baixadoPor: effectiveActorName,
              baixadoEmIso: new Date().toISOString(),
              ...(fObs.trim() ? { robs: fObs.trim() } : {}),
            }),
          );
        } else {
          created.push(baseEntry);
        }
      }
      onUpdateState(
        (prev) => ({
          ...prev,
          ...(nextRnValue !== undefined ? { rn: Math.max(prev.rn || 0, nextRnValue) } : {}),
          l: [...prev.l, ...created],
        }),
        `Criou ${count} lançamento(s) "${fDesc.trim()}" (${resolvedOwnerLabel})`,
      );
      onNotify(
        isInternalOp
          ? `Cobrança interna da APEX salva em Contas a Receber e espelhada automaticamente em Contas a Pagar da APEX.`
          : fAlreadySettled && count === 1
            ? `Lançamento salvo e quitado (${resolvedOwnerLabel}).`
            : `Lançamento salvo com sucesso (${resolvedOwnerLabel}).`,
        true,
      );
      if (fAlreadySettled && count === 1 && created[0]) {
        const settledEntry = created[0];
        const ctx = buildSettlementReceiptContextFromLedger(
          state,
          settledEntry,
          settledEntry.baixas?.[0],
          assignedReceiptNo,
        );
        setReceiptModalState({ context: ctx, justSettled: true });
      }
    }
    setEntryModal({ open: false, tipo: 'r' });
  };

  const openSettleDialog = (entry: LedgerEntry) => {
    const remaining = getEntryRemainingAmount(entry);
    setSValor((remaining > 0 ? remaining : entry.valor).toFixed(2));
    setSDate(today);
    setSMethod(entry.forma || PAYMENT_METHODS[0]);
    setSNotes('');
    setSGenerateReceipt(true);
    setSConfirmStep(false);
    const ownerForSig =
      entry.tipo === 'p'
        ? (entry.cli ? state.c.find((c) => c.id === entry.cli) : null) || effectivePayableOwner
        : selfOfficeClient;
    const resolved = resolveDocumentManualSignature({
      currentUser: signingUser,
      company: ownerForSig,
      provider: state.config.prest,
      isInternalOfficeUser,
    });
    setSSigningSelection({
      useManualSignature: Boolean(resolved.active),
      manualSignatureScope: resolved.effectiveScope,
      useDigitalCertificate: false,
      certificateId: '',
    });
    setSettleEntry(entry);
  };

  const openReceiptModalForLedger = (entry: LedgerEntry, settlement?: PartialSettlement) => {
    const realized = getEntryRealizedEntries(entry);
    const targetSettlement = settlement || realized[realized.length - 1];
    const ctx = buildSettlementReceiptContextFromLedger(state, entry, targetSettlement);
    setReceiptModalState({ context: ctx, justSettled: false });
  };

  const buildLedgerTitlePdf = (entry: LedgerEntry) => {
    const isRec = entry.tipo === 'r';
    const paid = getEntryPaidAmount(entry);
    const remaining = getEntryRemainingAmount(entry);
    const realized = getEntryRealizedEntries(entry);
    const lastSettledBy = realized[realized.length - 1]?.baixadoPor || entry.baixadoPor;
    const st = getEntryStatus(entry, today);
    const statusText =
      st === 'pago'
        ? isRec
          ? 'Recebido'
          : 'Pago'
        : st === 'parcial'
          ? 'Parcial'
          : st === 'vencido'
            ? 'Vencido'
            : 'Em aberto';
    const clientObj = entry.cli ? state.c.find((c) => c.id === entry.cli) : undefined;
    const ownerCompany = !isRec ? clientObj || selfOfficeClient : selfOfficeClient;
    const counterpartyName = isRec
      ? clientObj?.nome || entry.avulsoPagador?.nome || 'Pagador avulso'
      : entry.forn || 'Fornecedor / Beneficiário';
    const counterpartyDoc = isRec
      ? clientObj?.doc || entry.avulsoPagador?.doc
      : entry.fornDoc;

    return generateFinancialTitlePdf({
      direction: isRec ? 'receber' : 'pagar',
      companyName: ownerCompany?.nome || state.config.prest.nome || 'APEX Inteligência Empresarial',
      companyDoc: ownerCompany?.doc || state.config.prest.cpf,
      companyContact:
        [ownerCompany?.tel || state.config.prest.contato, ownerCompany?.email || state.config.prest.email]
          .filter(Boolean)
          .join(' · ') || undefined,
      counterpartyName,
      counterpartyDoc,
      description: entry.desc,
      category: entry.categoria,
      documentoRef: entry.documentoRef,
      dueDate: entry.venc,
      totalAmount: entry.valor,
      paidAmount: paid,
      remainingAmount: remaining,
      statusLabel: statusText,
      paymentMethod: entry.forma || undefined,
      pixType: isRec ? entry.pixTipo || state.config.prest.pixTipo : undefined,
      pixKey: isRec ? entry.pixChave || state.config.prest.pixChave : undefined,
      notes: entry.observacoes || entry.robs,
      settledBy: lastSettledBy,
      settledDate: entry.pago,
    });
  };

  const handlePreviewLedgerPdf = async (entry: LedgerEntry) => {
    try {
      const { blob, filename } = buildLedgerTitlePdf(entry);
      const url = URL.createObjectURL(blob);
      if (onPreviewFile) {
        onPreviewFile({ mode: 'preview', name: filename, url, blob });
      } else {
        await triggerDownload(filename, blob);
      }
    } catch {
      onNotify('Não foi possível gerar o PDF deste lançamento.');
    }
  };

  const handleDownloadLedgerPdf = async (entry: LedgerEntry) => {
    try {
      const { blob, filename } = buildLedgerTitlePdf(entry);
      await triggerDownload(filename, blob);
    } catch {
      onNotify('Não foi possível baixar o PDF deste lançamento.');
    }
  };

  const handleOpenSendLedgerModal = (entry: LedgerEntry) => {
    const isRec = entry.tipo === 'r';
    const paid = getEntryPaidAmount(entry);
    const remaining = getEntryRemainingAmount(entry);
    const realized = getEntryRealizedEntries(entry);
    const lastSettledBy = realized[realized.length - 1]?.baixadoPor || entry.baixadoPor;
    const st = getEntryStatus(entry, today);
    const clientObj = entry.cli ? state.c.find((c) => c.id === entry.cli) : undefined;
    const ownerCompany = !isRec ? clientObj || selfOfficeClient : selfOfficeClient;
    const counterpartyName = isRec
      ? clientObj?.nome || entry.avulsoPagador?.nome || 'Pagador avulso'
      : entry.forn || 'Fornecedor / Beneficiário';
    const counterpartyPhone = isRec ? clientObj?.tel || entry.avulsoPagador?.tel : undefined;
    const counterpartyEmail = isRec ? clientObj?.email || entry.avulsoPagador?.email : undefined;
    const isSettled = st === 'pago' || realized.length > 0;
    const statusText =
      st === 'pago'
        ? isRec
          ? `Recebido (${formatDate(entry.pago || '')})`
          : `Pago (${formatDate(entry.pago || '')})`
        : st === 'parcial'
          ? `Parcial (${brl(paid)} de ${brl(entry.valor)})`
          : st === 'vencido'
            ? 'Vencido'
            : 'Em aberto';

    setSendModalPayload({
      kind: st === 'pago' ? 'recibo' : isRec ? 'cobranca' : 'pagamento',
      title:
        st === 'pago'
          ? isRec
            ? 'Recibo de Recebimento'
            : 'Recibo de Conta Paga'
          : isRec
            ? 'Conta a Receber'
            : 'Conta a Pagar',
      companyName: ownerCompany?.nome || state.config.prest.nome || 'APEX Inteligência Empresarial',
      counterpartyName,
      counterpartyPhone,
      counterpartyEmail,
      description: entry.desc,
      amount: entry.valor,
      paidAmount: paid,
      remainingAmount: remaining,
      dueDate: entry.venc,
      paidDate: entry.pago,
      statusLabel: statusText,
      forma: entry.forma || undefined,
      documentoRef: entry.documentoRef,
      pixKey: isRec ? entry.pixChave || state.config.prest.pixChave : undefined,
      pixType: isRec ? entry.pixTipo || state.config.prest.pixTipo : undefined,
      settledBy: lastSettledBy,
      onPreviewPdf: async () => {
        if (isSettled) {
          const ctx = buildSettlementReceiptContextFromLedger(
            state,
            entry,
            realized[realized.length - 1],
          );
          const res = await generateSettlementReceiptPdf(state, ctx);
          const url = URL.createObjectURL(res.blob);
          if (onPreviewFile) onPreviewFile({ mode: 'preview', name: res.filename, url, blob: res.blob });
          else await triggerDownload(res.filename, res.blob);
          return;
        }
        await handlePreviewLedgerPdf(entry);
      },
      onDownloadPdf: async () => {
        if (isSettled) {
          const ctx = buildSettlementReceiptContextFromLedger(
            state,
            entry,
            realized[realized.length - 1],
          );
          const res = await generateSettlementReceiptPdf(state, ctx);
          await triggerDownload(res.filename, res.blob);
          return;
        }
        await handleDownloadLedgerPdf(entry);
      },
    });
  };

  const handleRequestSettleConfirmation = (e: FormEvent) => {
    e.preventDefault();
    if (!settleEntry) return;
    const settleOwnerObj = settleEntry.tipo === 'p' ? effectivePayableOwner : activeClientObj;
    if (
      isStrictSingleCompanyMode &&
      (!settleOwnerObj || !isLedgerEntryInCompanyScope(settleEntry, state.c, settleOwnerObj.id))
    ) {
      onNotify('Acesso negado: este título pertence a outra empresa.');
      return;
    }
    const remaining = getEntryRemainingAmount(settleEntry);
    const entered = roundCurrency(Number(sValor));

    if (!entered || entered <= 0) {
      onNotify('Informe um valor válido maior que zero.');
      return;
    }
    if (entered > remaining) {
      onNotify(`O valor informado excede o saldo restante (${brl(remaining)}).`);
      return;
    }
    setSConfirmStep(true);
  };

  const handleExecuteConfirmedSettle = () => {
    if (!settleEntry) return;
    const isReceivable = settleEntry.tipo === 'r';
    const remaining = getEntryRemainingAmount(settleEntry);
    const entered = roundCurrency(Number(sValor));
    const remainingAfter = Math.max(0, roundCurrency(remaining - entered));
    const isPartial = remainingAfter > 0;
    const seq = sGenerateReceipt ? resolveNextOfficeReceiptNumber(state, sDate) : null;
    const nowIso = new Date().toISOString();

    const settlement: PartialSettlement = {
      id: uid(),
      data: sDate,
      valor: entered,
      forma: sMethod,
      baixadoPor: effectiveActorName,
      baixadoEmIso: nowIso,
      ...(seq ? { rnum: seq.numero } : {}),
      ...(sNotes.trim() ? { robs: sNotes.trim() } : {}),
    };

    const settledPreviewEntry = applyEntrySettlement(settleEntry, settlement);

    onUpdateState(
      (prev) => {
        let settledTarget: LedgerEntry | null = null;
        const mapped = prev.l.map((item) => {
          if (item.id !== settleEntry.id) return item;
          settledTarget = applyEntrySettlement(item, settlement);
          return settledTarget;
        });
        const nextBills =
          settledTarget &&
          settleEntry.id.startsWith(SYNCED_PORTAL_BILL_LEDGER_PREFIX) &&
          !isPartial
            ? (prev.clientFinancialBills || []).map((b) =>
                b.id === settleEntry.id.slice(SYNCED_PORTAL_BILL_LEDGER_PREFIX.length)
                  ? {
                      ...b,
                      pagoEm: sDate,
                      baixadoPor: effectiveActorName,
                      baixadoEmIso: nowIso,
                      atualizadoEm: today,
                      ...(seq ? { reciboNumero: seq.numero } : {}),
                    }
                  : b,
              )
            : prev.clientFinancialBills;
        return {
          ...prev,
          ...(seq ? { rn: Math.max(prev.rn || 0, seq.nextRn) } : {}),
          l: settledTarget ? propagateIntercompanyCounterpart(mapped, settledTarget) : mapped,
          clientFinancialBills: nextBills,
        };
      },
      isReceivable
        ? `Recebeu ${isPartial ? 'parcialmente ' : ''}"${settleEntry.desc}" (${brl(entered)} · ${sMethod}${seq ? ` · Recibo ${seq.numero}` : ''}) por ${effectiveActorName}`
        : `Pagou ${isPartial ? 'parcialmente ' : ''}conta "${settleEntry.desc}" (${brl(entered)} · ${sMethod}${seq ? ` · Recibo ${seq.numero}` : ''}) por ${effectiveActorName}`,
    );

    const shouldOpenReceipt = sGenerateReceipt;
    const savedSelection = { ...sSigningSelection };
    setSettleEntry(null);
    setSConfirmStep(false);

    if (shouldOpenReceipt) {
      const ctx = buildSettlementReceiptContextFromLedger(
        state,
        settledPreviewEntry,
        settlement,
        seq?.numero,
      );
      setReceiptModalState({
        context: ctx,
        justSettled: true,
        initialSelection: savedSelection,
      });
    }

    if (!isReceivable) {
      onNotify(
        isPartial
          ? `Pagamento parcial de ${brl(entered)} confirmado por ${effectiveActorName}. Saldo restante: ${brl(remainingAfter)}.`
          : `Pagamento baixado com sucesso por ${effectiveActorName}.`,
        true,
      );
      return;
    }

    onNotify(
      isPartial
        ? `Recebimento parcial (${brl(entered)}) confirmado por ${effectiveActorName} e integrado ao financeiro da APEX. Saldo restante: ${brl(remainingAfter)}.`
        : `Recebimento confirmado por ${effectiveActorName} e reconhecido como receita da APEX (Fluxo de Caixa e relatórios atualizados).`,
      true,
    );
  };

  const handleRemovePartial = (entry: LedgerEntry, settlementId: string) => {
    const ownerObj = entry.tipo === 'p' ? effectivePayableOwner : activeClientObj;
    if (
      isStrictSingleCompanyMode &&
      (!ownerObj || !isLedgerEntryInCompanyScope(entry, state.c, ownerObj.id))
    ) {
      onNotify('Acesso negado: este título pertence a outra empresa.');
      return;
    }
    const targetSettlement = getEntryRealizedEntries(entry).find((s) => s.id === settlementId);
    const amountInfo = targetSettlement ? ` no valor de ${brl(targetSettlement.valor)}` : '';
    setDeleteTarget({
      label: `Deseja realmente estornar a baixa de "${entry.desc}"${amountInfo}? O saldo em aberto do título será recomposto.`,
      onConfirm: () => {
        const updated = removeEntrySettlement(entry, settlementId);
        onUpdateState(
          (prev) => {
            let reversedTarget: LedgerEntry | null = null;
            const mapped = prev.l.map((item) => {
              if (item.id !== entry.id) return item;
              reversedTarget = removeEntrySettlement(item, settlementId);
              return reversedTarget;
            });
            const nextBills = entry.id.startsWith(SYNCED_PORTAL_BILL_LEDGER_PREFIX)
              ? (prev.clientFinancialBills || []).map((b) =>
                  b.id === entry.id.slice(SYNCED_PORTAL_BILL_LEDGER_PREFIX.length)
                    ? { ...b, pagoEm: null, atualizadoEm: today }
                    : b,
                )
              : prev.clientFinancialBills;
            return {
              ...prev,
              l: reversedTarget ? propagateIntercompanyCounterpart(mapped, reversedTarget) : mapped,
              clientFinancialBills: nextBills,
            };
          },
          `Estornou baixa de "${entry.desc}"${amountInfo}`,
        );
        if (historyEntryId === entry.id && getEntryRealizedEntries(updated).length === 0) {
          setHistoryEntryId(null);
        }
        setDeleteTarget(null);
        onNotify('Baixa estornada e financeiro atualizado.', true);
      },
    });
  };

  const handleDeleteEntry = (entry: LedgerEntry) => {
    const ownerObj = entry.tipo === 'p' ? effectivePayableOwner : activeClientObj;
    if (
      isStrictSingleCompanyMode &&
      (!ownerObj || !isLedgerEntryInCompanyScope(entry, state.c, ownerObj.id))
    ) {
      onNotify('Acesso negado: este título pertence a outra empresa.');
      return;
    }
    if (!canDelete) {
      onNotify('Seu perfil não permite excluir registros.');
      return;
    }
    const hasLinkedIntercompany = Boolean(entry.operacaoInterna && entry.linkedEntryId);
    setDeleteTarget({
      label: hasLinkedIntercompany
        ? `Deseja realmente excluir a operação interna "${entry.desc}" (${brl(entry.valor)})? Os lançamentos espelhados em Contas a Receber do Escritório e Contas a Pagar da APEX serão removidos em conjunto.`
        : `Deseja realmente excluir o lançamento "${entry.desc}" no valor de ${brl(entry.valor)}? Esta ação não pode ser desfeita.`,
      onConfirm: () => {
        const idsToRemove = new Set<string>([entry.id]);
        if (hasLinkedIntercompany && entry.linkedEntryId) {
          idsToRemove.add(entry.linkedEntryId);
        }
        onUpdateState(
          (prev) => ({
            ...prev,
            l: prev.l.filter(
              (item) => !idsToRemove.has(item.id) && item.linkedEntryId !== entry.id,
            ),
            clientFinancialBills: removeOriginPortalBillForLedgerEntry(
              prev.clientFinancialBills,
              entry.id,
            ),
          }),
          `Excluiu lançamento "${entry.desc}" (${brl(entry.valor)})`,
        );
        setDeleteTarget(null);
        onNotify('Lançamento excluído.', true);
      },
    });
  };

  const openCertSignatureForContract = (m: Contract) => {
    const cli = state.c.find((c) => c.id === m.cli);
    const plan = state.pl.find((p) => p.id === m.pl);
    const contractRef = `CT-MENS-${m.id.slice(-6).toUpperCase()}`;
    const contractTitle = m.desc || `Contrato do Plano — ${plan?.nome || 'Mensalidade'}`;
    setCertSigModal({
      contract: m,
      target: {
        documentName: `${contractRef}.pdf`,
        contractRef,
        contractTitle,
        clientId: m.cli,
        clientName: getClientName(state.c, m.cli),
        client: cli,
        existingSignature: m.assinaturaDigital,
        resolvePdfBytes: async () => {
          const acc = resolveDocumentAccountant(state);
          const form = createDefaultContractFormData(
            'prestacao_servicos_contabeis',
            cli,
            acc,
            state.config.prest,
          );
          form.honorariosMensais = m.valor;
          form.diaVencimentoHonorarios = m.dia;
          const built = buildContractDocument(form, acc, state.config.prest, contractRef);
          const { blob } = await generateContractPdf(built, acc, state.config.prest);
          return blobToUint8Array(blob);
        },
      },
    });
  };

  const renderLedger = (entryType: EntryType) => {
    const isRec = entryType === 'r';
    const activeAlertDays = isRec
      ? clampReceivableAlertDays(state.config.receivableAlertDays)
      : clampPayableAlertDays(state.config.payableAlertDays);

    const all =
      isRec && isApexReceivablesPortfolio
        ? filterLedgerEntriesForCompany(state.l, state.c, activeClientId, 'r')
        : requireCompanyScopedLedgerEntries(
            state.l,
            state.c,
            entryType === 'p' ? effectivePayableOwnerId : activeClientId,
            entryType,
          );
    const dueSoonCurrent = getDueSoonSummary(all, today, activeAlertDays, activeAlertDays);
    const dueSoonCount = isRec ? dueSoonCurrent.receivableCount : dueSoonCurrent.payableCount;
    const dueSoonTotal = isRec ? dueSoonCurrent.receivableTotal : dueSoonCurrent.payableTotal;
    const who = (l: LedgerEntry) =>
      isRec
        ? l.avulsoPagador?.nome || (l.cli ? getClientName(state.c, l.cli) : '')
        : l.forn || '';

    const filtered = all
      .filter((l) => {
        if (filterContractId && l.mid !== filterContractId) return false;
        const clientCode = l.cli ? getClientCode(state.c, l.cli) : '';
        if (codeFilter.trim() && !matchesEntityCodeFilter(clientCode, codeFilter)) return false;
        const realized = getEntryRealizedEntries(l);
        const receiptNums = realized.map((b) => b.rnum || '').join(' ');
        if (
          searchQ &&
          !`${clientCode} ${l.desc} ${who(l)} ${l.categoria || ''} ${l.documentoRef || ''} ${l.centroCusto || ''} ${l.fornDoc || ''} ${l.rnum || ''} ${receiptNums}`
            .toLowerCase()
            .includes(searchQ.toLowerCase())
        )
          return false;
        if (statusFilter === 'vencendo') {
          const info = isRec
            ? getReceivableDueSoonInfo(l, today, activeAlertDays)
            : getPayableDueSoonInfo(l, today, activeAlertDays);
          if (!info.isDueSoon) return false;
        } else if (statusFilter && getEntryStatus(l, today) !== statusFilter) {
          return false;
        }
        if (personFilter && (isRec ? l.cli !== personFilter : (l.forn || '') !== personFilter))
          return false;
        if (isRec && scopeFilter === 'external' && isIntercompanyEntry(l, state.c)) return false;
        if (isRec && scopeFilter === 'internal' && !isIntercompanyEntry(l, state.c)) return false;
        if (dateFrom || dateTo) {
          if (dateField === 'pago') {
            const matchesPaid = realized.some(
              (b) => (!dateFrom || b.data >= dateFrom) && (!dateTo || b.data <= dateTo),
            );
            if (!matchesPaid) return false;
          } else {
            if (dateFrom && l.venc < dateFrom) return false;
            if (dateTo && l.venc > dateTo) return false;
          }
        }
        if (valMin && l.valor < Number(valMin)) return false;
        if (valMax && l.valor > Number(valMax)) return false;
        if (isRec && planFilter) {
          const pid = getEntryPlanId(l, state.m);
          if (planFilter === '-' ? Boolean(pid) : pid !== planFilter) return false;
        }
        if (
          methodFilter &&
          (l.forma || '') !== methodFilter &&
          !realized.some((b) => b.forma === methodFilter)
        )
          return false;
        return true;
      })
      .sort((a, b) => {
        if (sortBy === 'vencd') return b.venc.localeCompare(a.venc);
        if (sortBy === 'valor') return b.valor - a.valor;
        if (sortBy === 'valora') return a.valor - b.valor;
        if (sortBy === 'nome') return who(a).localeCompare(who(b));
        return a.venc.localeCompare(b.venc);
      });

    const totalListed = sumValues(filtered);
    const openListed = sumRemaining(filtered);
    const contractFiltered = filterContractId
      ? state.m.find((m) => m.id === filterContractId)
      : null;

    const suppliers = [...new Set(all.filter((l) => l.tipo === 'p' && l.forn).map((l) => l.forn as string))].sort();

    const receivableClients = isRec
      ? state.c.filter((c) => all.some((entry) => entry.cli === c.id))
      : [];
    const hasIntercompanyInList = all.some((entry) => isIntercompanyEntry(entry, state.c));

    return (
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-xl font-extrabold tracking-tight">
            {isRec ? 'Contas a Receber' : 'Contas a Pagar'}
            {isRec && isApexReceivablesPortfolio
              ? ' — Empresas clientes da APEX'
              : !isRec && effectivePayableOwner
                ? ` — ${effectivePayableOwner.codigo ? `${effectivePayableOwner.codigo} · ` : ''}${effectivePayableOwner.nome}`
                : activeClientObj
                  ? ` — ${activeClientObj.codigo ? `${activeClientObj.codigo} · ` : ''}${activeClientObj.nome}`
                  : ''}
          </h2>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              data-testid="finance-unified-report-btn"
              onClick={() =>
                setUnifiedReportKey(isRec ? 'fin_contas_receber' : 'fin_contas_pagar')
              }
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#D8E1EE] dark:border-[#22314D] bg-white dark:bg-[#111F36] px-3.5 py-2 text-xs font-bold text-[#0B1F40] dark:text-[#F1F3F8] hover:border-[#0D7B7B] transition cursor-pointer whitespace-nowrap"
            >
              <FileText className="h-3.5 w-3.5 text-[#0D7B7B] dark:text-[#5EEAD4]" aria-hidden="true" />
              Relatório PDF
            </button>
            {isRec && (
              <button
                type="button"
                data-testid="sync-contract-receivables-btn"
                onClick={handleManualSyncContractReceivables}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[#D4A437]/50 bg-[#FDF9EC] dark:bg-[#1C1A12] text-[#8A6512] dark:text-[#E5BD59] px-3.5 py-2 text-xs font-bold hover:brightness-95 transition cursor-pointer whitespace-nowrap"
                title="Verificar e atualizar mensalidades dos contratos ativos das empresas clientes"
              >
                <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                Atualizar mensalidades
              </button>
            )}
            <button
              type="button"
              onClick={() => openEntryDialog(entryType)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#0B1F40] dark:bg-[#D4A437] text-white dark:text-[#1A1305] px-4 py-2 text-sm font-bold hover:brightness-110 transition cursor-pointer whitespace-nowrap"
            >
              <Plus className="h-4 w-4" />
              {isRec ? 'Nova conta a receber' : 'Nova conta a pagar'}
            </button>
          </div>
        </div>

        {dueSoonCount > 0 && (
          <div
            role="region"
            aria-label={`Alerta de ${isRec ? 'contas a receber' : 'contas a pagar'} vencendo nos próximos ${activeAlertDays} dias`}
            className="rounded-xl border border-[#D97706]/40 dark:border-[#D4A437]/40 bg-[#FFFBEB]/90 dark:bg-[#192334] px-4 py-3 flex flex-wrap items-center justify-between gap-3"
          >
            <div className="flex items-center gap-3 min-w-0">
              <div className="h-8 w-8 rounded-lg bg-[#FEF3C7] dark:bg-[#2A261C] border border-[#D97706]/30 dark:border-[#D4A437]/35 text-[#B45309] dark:text-[#FBBF24] flex items-center justify-center shrink-0">
                <BellRing className="h-4 w-4" aria-hidden="true" />
              </div>
              <div className="min-w-0">
                <div className="text-sm font-extrabold text-[#0B1F40] dark:text-[#F1F3F8]">
                  {dueSoonCount}{' '}
                  {dueSoonCount === 1
                    ? isRec
                      ? 'conta a receber vence'
                      : 'conta a pagar vence'
                    : isRec
                      ? 'contas a receber vencem'
                      : 'contas a pagar vencem'}{' '}
                  nos próximos {activeAlertDays} {activeAlertDays === 1 ? 'dia' : 'dias'}
                </div>
                <div className="text-xs text-[#4B5A73] dark:text-[#B3BFD3] font-mono-num">
                  Total em alerta:{' '}
                  <strong
                    className={
                      isRec
                        ? 'text-[#0E7A4F] dark:text-[#4CC38A]'
                        : 'text-[#B03A2E] dark:text-[#F07B6E]'
                    }
                  >
                    {brl(dueSoonTotal)}
                  </strong>{' '}
                  · Antecedência configurada: {activeAlertDays}{' '}
                  {activeAlertDays === 1 ? 'dia' : 'dias'}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() =>
                  setStatusFilter((prev) => (prev === 'vencendo' ? '' : 'vencendo'))
                }
                className={`rounded-lg border px-3 py-1.5 text-xs font-bold transition cursor-pointer whitespace-nowrap ${
                  statusFilter === 'vencendo'
                    ? 'border-[#0B1F40] dark:border-[#D4A437] bg-[#0B1F40] dark:bg-[#D4A437] text-white dark:text-[#1A1305]'
                    : 'border-[#D97706]/40 dark:border-[#D4A437]/40 bg-white dark:bg-[#111F36] text-[#B45309] dark:text-[#FBBF24] hover:bg-[#FEF3C7]/60 dark:hover:bg-[#17263F]'
                }`}
              >
                {statusFilter === 'vencendo' ? 'Mostrar todas' : 'Filtrar vencendo'}
              </button>
              {onOpenSettings && (
                <button
                  type="button"
                  onClick={onOpenSettings}
                  className="inline-flex items-center gap-1 rounded-lg border border-[#E0E4EC] dark:border-[#2A3B59] bg-white dark:bg-[#111F36] px-2.5 py-1.5 text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3] hover:text-[#0B1F40] dark:hover:text-white transition cursor-pointer whitespace-nowrap"
                >
                  <Settings2 className="h-3.5 w-3.5" aria-hidden="true" />
                  Ajustar prazo
                </button>
              )}
            </div>
          </div>
        )}

        <div className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] p-3 sm:p-3.5 space-y-3">
          <div className="flex flex-wrap items-end gap-2 sm:gap-2.5">
            <label className="w-full sm:w-36 shrink-0 text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
              Código
              <div className="relative mt-1">
                <Hash className="h-3.5 w-3.5 text-[#7D8B9F] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="search"
                  data-testid="finance-code-filter"
                  value={codeFilter}
                  onChange={(e) => setCodeFilter(e.target.value)}
                  placeholder="CLI-0001"
                  className="w-full rounded-lg border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] pl-7 pr-2 py-1.5 text-sm font-mono-num font-normal text-[#0B1F40] dark:text-[#F1F3F8]"
                />
              </div>
            </label>

            <label className="flex-1 min-w-[160px] sm:min-w-[200px] text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
              Buscar
              <input
                type="search"
                value={searchQ}
                onChange={(e) => setSearchQ(e.target.value)}
                placeholder={isRec ? 'Descrição, cliente ou código' : 'Descrição, fornecedor ou código'}
                className="mt-1 w-full rounded-lg border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-1.5 text-sm font-normal text-[#0B1F40] dark:text-[#F1F3F8]"
              />
            </label>

            <label className="w-[calc(50%-0.25rem)] sm:w-auto sm:min-w-[140px] text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
              Situação
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="mt-1 w-full rounded-lg border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-1.5 text-sm font-normal text-[#0B1F40] dark:text-[#F1F3F8]"
              >
                <option value="">Todas</option>
                <option value="aberto">Em aberto</option>
                <option value="vencendo">
                  Vencendo (próximos {activeAlertDays}d)
                </option>
                <option value="parcial">Parciais</option>
                <option value="vencido">Vencidas</option>
                <option value="pago">{isRec ? 'Recebidas' : 'Pagas'}</option>
              </select>
            </label>

            {isRec && isApexReceivablesPortfolio && receivableClients.length > 0 && (
              <label className="w-[calc(50%-0.25rem)] sm:w-auto sm:min-w-[180px] text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
                Empresa / Cliente
                <select
                  data-testid="finance-receivable-client-filter"
                  value={personFilter}
                  onChange={(e) => setPersonFilter(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-1.5 text-sm font-normal text-[#0B1F40] dark:text-[#F1F3F8]"
                >
                  <option value="">Todas as empresas ({receivableClients.length})</option>
                  {receivableClients.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.codigo ? `${c.codigo} · ` : ''}
                      {c.nome}
                      {isSelfOfficeClient(c) ? ' (Operação interna)' : ''}
                    </option>
                  ))}
                </select>
              </label>
            )}

            {isRec && isApexReceivablesPortfolio && hasIntercompanyInList && (
              <label className="min-w-[175px] text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
                Origem da receita
                <select
                  data-testid="finance-receivable-scope-filter"
                  value={scopeFilter}
                  onChange={(e) =>
                    setScopeFilter(e.target.value as '' | 'external' | 'internal')
                  }
                  className="mt-1 w-full rounded-lg border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-1.5 text-sm font-normal text-[#0B1F40] dark:text-[#F1F3F8]"
                >
                  <option value="">Todas (Clientes + Interna)</option>
                  <option value="external">Somente clientes externos</option>
                  <option value="internal">Operações internas (APEX)</option>
                </select>
              </label>
            )}

            {!isRec && (
              <label className="min-w-[160px] text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
                Fornecedor
                <select
                  value={personFilter}
                  onChange={(e) => setPersonFilter(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-1.5 text-sm font-normal text-[#0B1F40] dark:text-[#F1F3F8]"
                >
                  <option value="">Todos</option>
                  {suppliers.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              </label>
            )}

            <label className="min-w-[160px] text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
              Ordenar por
              <select
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value)}
                className="mt-1 w-full rounded-lg border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-1.5 text-sm font-normal text-[#0B1F40] dark:text-[#F1F3F8]"
              >
                <option value="venc">Vencimento (mais antigo)</option>
                <option value="vencd">Vencimento (mais recente)</option>
                <option value="valor">Maior valor</option>
                <option value="valora">Menor valor</option>
                <option value="nome">{isRec ? 'Cliente (A–Z)' : 'Fornecedor (A–Z)'}</option>
              </select>
            </label>

            <button
              type="button"
              onClick={() => setShowMoreFilters((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#E0E4EC] dark:border-[#22314D] bg-[#F1F3F9] dark:bg-[#17263F] px-3 py-1.5 text-xs font-bold cursor-pointer whitespace-nowrap"
            >
              <SlidersHorizontal className="h-3.5 w-3.5" />
              {showMoreFilters ? 'Menos filtros' : 'Mais filtros'}
            </button>

            {(searchQ || codeFilter || statusFilter || personFilter || scopeFilter || dateFrom || dateTo || valMin || valMax || planFilter || methodFilter) && (
              <button
                type="button"
                onClick={() => {
                  setSearchQ('');
                  setCodeFilter('');
                  setStatusFilter('');
                  setPersonFilter('');
                  setScopeFilter('');
                  setDateFrom('');
                  setDateTo('');
                  setValMin('');
                  setValMax('');
                  setPlanFilter('');
                  setMethodFilter('');
                }}
                className="text-xs font-bold text-[#8C6A12] dark:text-[#D4A437] hover:underline py-1.5 cursor-pointer"
              >
                Limpar filtros
              </button>
            )}
          </div>

          {showMoreFilters && (
            <div className="pt-3 border-t border-dashed border-[#E0E4EC] dark:border-[#22314D] grid grid-cols-1 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
              <label className="text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
                Filtrar data por
                <select
                  value={dateField}
                  onChange={(e) => setDateField(e.target.value as 'venc' | 'pago')}
                  className="mt-1 w-full rounded-lg border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-2.5 py-1.5 text-sm font-normal"
                >
                  <option value="venc">Vencimento</option>
                  <option value="pago">{isRec ? 'Recebimento' : 'Pagamento'}</option>
                </select>
              </label>
              <label className="text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
                De
                <input
                  type="date"
                  value={dateFrom}
                  onChange={(e) => setDateFrom(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-2.5 py-1.5 text-sm font-normal"
                />
              </label>
              <label className="text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
                Até
                <input
                  type="date"
                  value={dateTo}
                  onChange={(e) => setDateTo(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-2.5 py-1.5 text-sm font-normal"
                />
              </label>
              <label className="text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
                Valor mín. (R$)
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={valMin}
                  onChange={(e) => setValMin(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-2.5 py-1.5 text-sm font-normal"
                />
              </label>
              <label className="text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
                Valor máx. (R$)
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={valMax}
                  onChange={(e) => setValMax(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-2.5 py-1.5 text-sm font-normal"
                />
              </label>
              <label className="text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
                Forma
                <select
                  value={methodFilter}
                  onChange={(e) => setMethodFilter(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-2.5 py-1.5 text-sm font-normal"
                >
                  <option value="">Todas</option>
                  {PAYMENT_METHODS.map((pm) => (
                    <option key={pm} value={pm}>
                      {pm}
                    </option>
                  ))}
                </select>
              </label>
              {isRec && (
                <label className="text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
                  Plano
                  <select
                    value={planFilter}
                    onChange={(e) => setPlanFilter(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-2.5 py-1.5 text-sm font-normal"
                  >
                    <option value="">Todos</option>
                    <option value="-">Sem plano</option>
                    {state.pl.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.nome}
                      </option>
                    ))}
                  </select>
                </label>
              )}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#4B5A73] dark:text-[#B3BFD3]">
            <span>
              {filtered.length} de {all.length} conta(s) · Total{' '}
              <strong className="font-mono-num text-[#0B1F40] dark:text-[#F1F3F8]">{brl(totalListed)}</strong>
              {openListed > 0 && openListed < totalListed && (
                <>
                  {' '}· Em aberto{' '}
                  <strong className="font-mono-num text-[#0B1F40] dark:text-[#F1F3F8]">
                    {brl(openListed)}
                  </strong>
                </>
              )}
            </span>
            {contractFiltered && (
              <span>
                Parcelas de {getClientName(state.c, contractFiltered.cli)} ·{' '}
                <button
                  type="button"
                  onClick={onClearContractFilter}
                  className="font-bold text-[#8C6A12] dark:text-[#D4A437] hover:underline cursor-pointer"
                >
                  Ver todas
                </button>
              </span>
            )}
          </div>
        </div>

        <div className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] overflow-x-auto">
          {filtered.length ? (
            <table className="w-full text-xs sm:text-sm border-collapse min-w-[660px]">
              <thead>
                <tr className="bg-[#F1F3F9] dark:bg-[#17263F] text-left text-[11px] sm:text-xs font-bold uppercase tracking-wider text-[#4B5A73] dark:text-[#B3BFD3]">
                  <th className="px-3 sm:px-4 py-2.5">Vencimento</th>
                  <th className="px-3 sm:px-4 py-2.5">Descrição</th>
                  <th className="px-3 sm:px-4 py-2.5">{isRec ? 'Cliente' : 'Fornecedor'}</th>
                  <th className="px-3 sm:px-4 py-2.5 text-right">Valor</th>
                  <th className="px-3 sm:px-4 py-2.5">Situação</th>
                  <th className="px-3 sm:px-4 py-2.5 text-right">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E0E4EC] dark:divide-[#22314D]">
                {filtered.map((l) => {
                  const st = getEntryStatus(l, today);
                  const realized = getEntryRealizedEntries(l);
                  const paid = getEntryPaidAmount(l);
                  const remaining = getEntryRemainingAmount(l);
                  const pct = l.valor > 0 ? Math.min(100, Math.round((paid / l.valor) * 100)) : 0;
                  const label =
                    st === 'pago'
                      ? isRec
                        ? 'Recebido'
                        : 'Pago'
                      : st === 'parcial'
                        ? l.venc < today
                          ? 'Parcial (vencido)'
                          : 'Parcial'
                        : st === 'vencido'
                          ? 'Vencido'
                          : 'Em aberto';
                  const tone =
                    st === 'pago'
                      ? 'success'
                      : st === 'vencido' || (st === 'parcial' && l.venc < today)
                        ? 'danger'
                        : 'warning';
                  const singleRealized = realized.length === 1 ? realized[0] : null;
                  const entryDueSoon = isRec
                    ? getReceivableDueSoonInfo(l, today, activeAlertDays)
                    : getPayableDueSoonInfo(l, today, activeAlertDays);
                  const isHighlightedPayable = Boolean(entryDueSoon?.isDueSoon);
                  const payableCountdownText =
                    entryDueSoon && entryDueSoon.isDueSoon
                      ? entryDueSoon.daysRemaining === 0
                        ? 'Vence hoje'
                        : entryDueSoon.daysRemaining === 1
                          ? 'Vence amanhã'
                          : `Vence em ${entryDueSoon.daysRemaining} dias`
                      : null;
                  return (
                    <tr
                      key={l.id}
                      data-due-soon={isHighlightedPayable ? 'true' : undefined}
                      className={
                        isHighlightedPayable
                          ? 'bg-[#FFFBEB]/85 dark:bg-[#2A2416]/45 hover:bg-[#FEF3C7]/75 dark:hover:bg-[#332B19]/65'
                          : 'hover:bg-[#F1F3F9]/60 dark:hover:bg-[#17263F]/60'
                      }
                    >
                      <td
                        className={`px-4 py-2.5 font-mono-num whitespace-nowrap ${
                          isHighlightedPayable
                            ? 'border-l-4 border-l-[#D97706] dark:border-l-[#FBBF24] pl-3'
                            : ''
                        }`}
                      >
                        <div>{formatDate(l.venc)}</div>
                        {payableCountdownText && (
                          <div className="text-[11px] font-bold text-[#B45309] dark:text-[#FBBF24]">
                            {payableCountdownText}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-2.5">
                        <div className="font-semibold text-[#0B1F40] dark:text-[#F1F3F8]">
                          {l.desc}
                        </div>
                        {(l.categoria || l.documentoRef || l.competencia || l.centroCusto) && (
                          <div className="mt-0.5 text-[11px] text-[#4B5A73] dark:text-[#9DB2CE]">
                            {[
                              l.categoria,
                              l.documentoRef ? `Doc. ${l.documentoRef}` : null,
                              l.competencia ? `Comp. ${l.competencia}` : null,
                              l.centroCusto,
                            ]
                              .filter(Boolean)
                              .join(' · ')}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-2.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          {isRec && l.cli && getClientCode(state.c, l.cli) && (
                            <span className="font-mono-num text-[11px] font-bold text-[#4B5A73] dark:text-[#9DB2CE]">
                              {getClientCode(state.c, l.cli)}
                            </span>
                          )}
                          <span>{who(l) || '—'}</span>
                          {isRec && !l.cli && l.avulsoPagador?.nome && (
                            <span className="rounded bg-[#F1F3F9] dark:bg-[#17263F] border border-[#E0E4EC] dark:border-[#22314D] px-1.5 py-0.5 text-[10px] font-bold text-[#8C6A12] dark:text-[#D4A437]">
                              Avulso
                            </span>
                          )}
                        </div>
                        {isIntercompanyEntry(l, state.c) && (
                          <div className="mt-1">
                            <span
                              data-testid={`intercompany-badge-${l.id}`}
                              title={
                                isRec
                                  ? 'Operação interna: serviço contábil prestado pelo escritório à própria empresa APEX (eliminada na consolidação para evitar duplicidade).'
                                  : 'Operação interna: despesa contábil da própria empresa APEX junto ao escritório (eliminada na consolidação para evitar duplicidade).'
                              }
                              className="inline-flex items-center rounded bg-[#F0FDFA] dark:bg-[#0D2B2E] border border-[#0F766E]/30 dark:border-[#2DD4BF]/35 px-1.5 py-0.5 text-[10px] font-bold text-[#0F766E] dark:text-[#5EEAD4]"
                            >
                              Operação interna · APEX ↔ Escritório
                            </span>
                          </div>
                        )}
                        {!isRec && l.fornDoc && (
                          <div className="text-[11px] font-mono-num text-[#4B5A73] dark:text-[#9DB2CE]">
                            {l.fornDoc}
                          </div>
                        )}
                        {!isRec && l.cli && !activeClientId && (
                          <div className="text-[11px] font-semibold text-[#4B5A73] dark:text-[#9DB2CE]">
                            Empresa:{' '}
                            {getClientCode(state.c, l.cli)
                              ? `${getClientCode(state.c, l.cli)} · `
                              : ''}
                            {getClientName(state.c, l.cli)}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono-num whitespace-nowrap">
                        <div className="font-bold">{brl(l.valor)}</div>
                        {paid > 0 && remaining > 0 && (
                          <div className="mt-1 space-y-1">
                            <div className="text-[11px] text-[#4B5A73] dark:text-[#B3BFD3]">
                              {isRec ? 'Recebido' : 'Pago'}: {brl(paid)} · Rest.: {brl(remaining)}
                            </div>
                            <div className="ml-auto h-1.5 w-28 rounded-full bg-[#E0E4EC] dark:bg-[#22314D] overflow-hidden">
                              <div
                                className="h-full bg-[#C9A23A] rounded-full"
                                style={{ width: `${pct}%` }}
                              />
                            </div>
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-2.5">
                        <StatusLabel
                          tone={tone}
                          label={
                            isHighlightedPayable && st === 'aberto'
                              ? 'Vencendo em breve'
                              : label
                          }
                          showCheck={st === 'pago'}
                        />
                        {realized.length === 1 && singleRealized && (
                          <div className="text-xs text-[#4B5A73] dark:text-[#B3BFD3]">
                            em {formatDate(singleRealized.data)}
                            {remaining > 0 ? ` (${brl(singleRealized.valor)})` : ''}
                            {singleRealized.forma ? ` · ${singleRealized.forma}` : ''}
                          </div>
                        )}
                        {realized.length > 1 && (
                          <div className="text-xs text-[#4B5A73] dark:text-[#B3BFD3] font-mono-num">
                            {realized.length} baixas · {brl(paid)}
                          </div>
                        )}
                        {realized.length > 0 && (realized[realized.length - 1]?.baixadoPor || l.baixadoPor) && (
                          <div
                            data-testid="ledger-row-settled-by"
                            className="mt-0.5 text-[11px] text-[#4B5A73] dark:text-[#9DB2CE]"
                          >
                            Baixado por:{' '}
                            <strong className="text-[#0B1F40] dark:text-[#F1F5FB]">
                              {realized[realized.length - 1]?.baixadoPor || l.baixadoPor}
                            </strong>
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-2.5 text-right whitespace-nowrap">
                        <div className="inline-flex flex-wrap items-center justify-end gap-2">
                          {remaining > 0 && (
                            <button
                              type="button"
                              data-testid="ledger-row-settle-btn"
                              onClick={() => openSettleDialog(l)}
                              className="text-xs font-bold text-[#0E7A4F] dark:text-[#4CC38A] hover:underline cursor-pointer"
                            >
                              {isRec ? 'Receber' : 'Baixar'}
                            </button>
                          )}
                          {realized.length > 0 && (
                            <button
                              type="button"
                              data-testid="ledger-row-receipt-btn"
                              onClick={() => openReceiptModalForLedger(l, singleRealized ?? undefined)}
                              className="inline-flex items-center gap-0.5 text-xs font-bold text-[#0B5B53] dark:text-[#5EEAD4] hover:underline cursor-pointer"
                            >
                              <ReceiptText className="h-3 w-3" aria-hidden="true" />
                              Visualizar Recibo
                            </button>
                          )}
                          {realized.length > 0 && (realized.length > 1 || remaining > 0) && (
                            <button
                              type="button"
                              onClick={() => setHistoryEntryId(l.id)}
                              className="text-xs font-bold text-[#0B1F40] dark:text-[#7FA6EB] hover:underline cursor-pointer"
                            >
                              Baixas ({realized.length})
                            </button>
                          )}
                          {realized.length === 1 && remaining <= 0 && singleRealized && (
                            <button
                              type="button"
                              onClick={() => handleRemovePartial(l, singleRealized.id)}
                              className="text-xs font-bold text-[#8C6A12] dark:text-[#D4A437] hover:underline cursor-pointer"
                            >
                              Desfazer
                            </button>
                          )}
                          <button
                            type="button"
                            data-testid="ledger-row-edit-btn"
                            onClick={() => openEntryDialog(l.tipo, l)}
                            className="text-xs font-bold text-[#14366B] dark:text-[#8BB7F6] hover:underline cursor-pointer"
                          >
                            Editar
                          </button>
                          <button
                            type="button"
                            data-testid="ledger-row-pdf-btn"
                            onClick={() => void handlePreviewLedgerPdf(l)}
                            className="inline-flex items-center gap-0.5 text-xs font-bold text-[#8C6A12] dark:text-[#D4A437] hover:underline cursor-pointer"
                          >
                            <Eye className="h-3 w-3" aria-hidden="true" />
                            Visualizar PDF
                          </button>
                          <button
                            type="button"
                            data-testid="ledger-row-send-btn"
                            onClick={() => handleOpenSendLedgerModal(l)}
                            className="inline-flex items-center gap-0.5 text-xs font-bold text-[#0F766E] dark:text-[#5EEAD4] hover:underline cursor-pointer"
                          >
                            <Send className="h-3 w-3" aria-hidden="true" />
                            Enviar
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteEntry(l)}
                            className="text-xs font-bold text-[#B03A2E] dark:text-[#F07B6E] hover:underline cursor-pointer"
                          >
                            Excluir
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr className="border-t border-[#E0E4EC] dark:border-[#22314D] bg-[#F1F3F9]/50 dark:bg-[#17263F]/50 font-bold">
                  <td colSpan={3} className="px-4 py-2.5">
                    Total listado
                  </td>
                  <td className="px-4 py-2.5 text-right font-mono-num">{brl(totalListed)}</td>
                  <td colSpan={2} className="px-4 py-2.5 text-xs font-mono-num text-[#4B5A73] dark:text-[#B3BFD3]">
                    {openListed > 0 && openListed < totalListed
                      ? `Saldo em aberto: ${brl(openListed)}`
                      : null}
                  </td>
                </tr>
              </tfoot>
            </table>
          ) : (
            <div className="p-8 text-center text-sm text-[#4B5A73] dark:text-[#B3BFD3]">
              {all.length ? 'Nenhuma conta encontrada com esses filtros.' : 'Nenhuma conta nesta lista.'}
            </div>
          )}
        </div>
      </div>
    );
  };



  const renderCompanyGate = () => {
    const isRec = subView === 'receber';
    const gateFilteredCompanies = state.c.filter((company) => {
      if (!codeFilter.trim()) return true;
      const q = codeFilter.trim().toLowerCase();
      return (
        matchesEntityCodeFilter(company.codigo, codeFilter) ||
        company.nome.toLowerCase().includes(q) ||
        (company.doc || '').toLowerCase().includes(q)
      );
    });
    return (
      <section
        data-testid="finance-company-selector"
        aria-label={`Seleção de empresa para ${isRec ? 'Contas a Receber' : 'Contas a Pagar'}`}
        className="rounded-2xl border border-[#D8E1EE] dark:border-[#1B3050] bg-white dark:bg-[#0D1B33] p-5 sm:p-6 space-y-5 shadow-[0_10px_26px_-22px_rgba(6,17,36,0.45)]"
      >
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#E3EAF4] dark:border-[#1B3050] pb-4">
          <div className="space-y-1 max-w-2xl">
            <div className="inline-flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-wider text-[#8A6512] dark:text-[#E5BD59]">
              <Lock className="h-3.5 w-3.5" aria-hidden="true" />
              Isolamento Individual por Empresa
            </div>
            <h2 className="font-display text-lg sm:text-xl font-extrabold text-[#0A1D3B] dark:text-[#F1F5FB]">
              Selecione uma empresa para acessar {isRec ? 'Contas a Receber' : 'Contas a Pagar'}
            </h2>
            <p className="text-xs sm:text-sm text-[#4A5E7A] dark:text-[#9DB2CE]">
              Cada empresa possui seu próprio controle financeiro individual e isolado — nenhuma empresa acessa ou compartilha lançamentos de outra. A visão consolidada geral fica disponível apenas no Painel Administrativo.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="search"
              data-testid="finance-gate-code-filter"
              aria-label="Filtrar empresa por código ou nome"
              placeholder="Filtrar por código (CLI)..."
              value={codeFilter}
              onChange={(e) => setCodeFilter(e.target.value)}
              className="w-52 rounded-xl border border-[#DCE5F2] dark:border-[#1B3050] bg-[#F4F7FC] dark:bg-[#091529] px-3 py-2 text-xs font-mono-num text-[#0A1D3B] dark:text-[#F1F5FB]"
            />
            <div className="inline-flex items-center gap-1.5 rounded-xl border border-[#DCE5F2] dark:border-[#1B3050] bg-[#F4F7FC] dark:bg-[#091529] px-3 py-2 text-xs font-bold text-[#4A5E7A] dark:text-[#9DB2CE]">
              <ShieldCheck className="h-4 w-4 text-[#0E7A54] dark:text-[#34D399] shrink-0" aria-hidden="true" />
              <span>{isRec ? 'Nova conta a receber' : 'Nova conta a pagar'} disponível apenas por empresa</span>
            </div>
          </div>
        </div>

        {gateFilteredCompanies.length > 0 ? (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3.5">
            {gateFilteredCompanies.map((company) => (
              <button
                key={company.id}
                type="button"
                data-testid={`finance-select-company-${company.id}`}
                onClick={() => onSelectActiveClient?.(company.id)}
                className="group text-left rounded-xl border border-[#D8E1EE] dark:border-[#1E3458] bg-[#F8FAFD] dark:bg-[#091529] hover:border-[#D4A437] dark:hover:border-[#D4A437] hover:bg-white dark:hover:bg-[#10203C] p-4 transition flex flex-col justify-between gap-3 cursor-pointer"
              >
                <div className="flex items-start gap-3 min-w-0">
                  <div className="h-10 w-10 rounded-xl bg-[#0A1D3D] dark:bg-[#172D54] text-[#F5D67B] flex items-center justify-center shrink-0">
                    <Building2 className="h-5 w-5" aria-hidden="true" />
                  </div>
                  <div className="min-w-0 flex-1">
                    {company.codigo && (
                      <span className="inline-block mb-1 rounded-md bg-[#EBF1FA] dark:bg-[#172B4D] px-1.5 py-0.5 text-[10px] font-extrabold font-mono-num text-[#0A1D3B] dark:text-[#93C5FD]">
                        {company.codigo}
                      </span>
                    )}
                    <div className="font-display text-sm font-extrabold text-[#0A1D3B] dark:text-[#F1F5FB] truncate group-hover:text-[#0A1D3D] dark:group-hover:text-[#F5D67B]">
                      {company.nome}
                    </div>
                    <div className="mt-0.5 text-[11px] font-mono-num text-[#4A5E7A] dark:text-[#9DB2CE] truncate">
                      {company.doc || 'Documento não informado'}
                    </div>
                    <div className="mt-1 text-[11px] font-semibold text-[#5A6D88] dark:text-[#8FA4C2]">
                      {TAX_REGIME_SHORT_LABELS[company.regime || 'simples_nacional']}
                    </div>
                  </div>
                </div>

                <div className="pt-2.5 border-t border-[#E3EAF4] dark:border-[#1B3050] flex items-center justify-between text-xs font-extrabold text-[#8A6512] dark:text-[#E5BD59]">
                  <span>Abrir {isRec ? 'Contas a Receber' : 'Contas a Pagar'}</span>
                  <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
                </div>
              </button>
            ))}
          </div>
        ) : (
          <div className="rounded-xl border border-dashed border-[#CBD7E8] dark:border-[#243756] p-8 text-center text-sm text-[#4A5E7A] dark:text-[#9DB2CE]">
            {state.c.length === 0
              ? 'Nenhum cliente cadastrado. Cadastre um cliente em Clientes para gerenciar Contas a Receber e Contas a Pagar.'
              : 'Nenhuma empresa encontrada com esse código ou nome.'}
          </div>
        )}
      </section>
    );
  };

  return (
    <div className="space-y-4">
      {activeClientObj && (
        <div
          data-testid="finance-active-company-banner"
          className="rounded-xl border border-[#D4A437]/50 bg-[#FDF9EC] dark:bg-[#1C1A12] px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs"
        >
          <div className="flex items-center gap-2 min-w-0">
            <Lock className="h-4 w-4 text-[#8C6A12] dark:text-[#E5BD59] shrink-0" aria-hidden="true" />
            <span className="text-[#0A1D3B] dark:text-[#F1F5FB] truncate">
              {subView === 'receber' && isSelfOfficeSelected ? (
                <>
                  Carteira de recebíveis de{' '}
                  <strong className="font-extrabold">{activeClientObj.nome}</strong> — exibindo honorários, mensalidades e cobranças das empresas clientes que pagam ao escritório.
                </>
              ) : (
                <>
                  Ambiente individual de{' '}
                  <strong className="font-extrabold">{activeClientObj.nome}</strong>
                  {activeClientObj.doc ? ` (${activeClientObj.doc})` : ''} — dados financeiros isolados, sem vínculo com outras empresas.
                </>
              )}
            </span>
          </div>
          {onClearActiveClient && (
            <button
              type="button"
              onClick={onClearActiveClient}
              className="rounded-lg border border-[#D4A437]/60 bg-white dark:bg-[#111F36] px-2.5 py-1 text-[11px] font-bold text-[#8C6A12] dark:text-[#E5BD59] hover:brightness-95 cursor-pointer whitespace-nowrap"
            >
              {requiresCompanyGate || subView === 'pagar' ? 'Trocar empresa' : 'Ver todas as empresas'}
            </button>
          )}
        </div>
      )}

      {requiresCompanyGate ? (
        renderCompanyGate()
      ) : (
        <>
          {apexConsolidated && subView !== 'planos' && (
            <section
              data-testid="finance-apex-consolidated-strip"
              aria-label="Saldos centralizados da APEX"
              className="rounded-xl border border-slate-200 dark:border-[#1B3050] bg-white dark:bg-[#0D1B33] px-4 py-3 grid grid-cols-2 lg:grid-cols-5 gap-3 text-xs"
            >
              <div>
                <div className="text-[10.5px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Saldo Disponível APEX
                </div>
                <div
                  className={`mt-0.5 text-base font-extrabold font-mono-num tabular-nums ${
                    apexConsolidated.caixa.saldoDisponivel >= 0
                      ? 'text-slate-900 dark:text-white'
                      : 'text-rose-700 dark:text-rose-400'
                  }`}
                >
                  {brl(apexConsolidated.caixa.saldoDisponivel)}
                </div>
              </div>
              <div>
                <div className="text-[10.5px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Saldo Projetado
                </div>
                <div
                  className={`mt-0.5 text-base font-extrabold font-mono-num tabular-nums ${
                    apexConsolidated.caixa.saldoProjetado >= 0
                      ? 'text-teal-700 dark:text-teal-300'
                      : 'text-rose-700 dark:text-rose-400'
                  }`}
                >
                  {brl(apexConsolidated.caixa.saldoProjetado)}
                </div>
              </div>
              <div>
                <div className="text-[10.5px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  A Receber (Clientes)
                </div>
                <div className="mt-0.5 text-base font-extrabold font-mono-num tabular-nums text-emerald-700 dark:text-emerald-400">
                  {brl(apexConsolidated.contasAReceber.emAberto)}
                </div>
              </div>
              <div>
                <div className="text-[10.5px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  A Pagar (APEX)
                </div>
                <div className="mt-0.5 text-base font-extrabold font-mono-num tabular-nums text-slate-900 dark:text-white">
                  {brl(apexConsolidated.contasAPagar.emAberto)}
                </div>
              </div>
              <div className="col-span-2 lg:col-span-1">
                <div className="text-[10.5px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Resultado ({monthLabel(currentMonth)})
                </div>
                <div
                  className={`mt-0.5 text-base font-extrabold font-mono-num tabular-nums ${
                    apexConsolidated.caixa.resultadoPeriodo >= 0
                      ? 'text-emerald-700 dark:text-emerald-400'
                      : 'text-rose-700 dark:text-rose-400'
                  }`}
                >
                  {brl(apexConsolidated.caixa.resultadoPeriodo)}
                </div>
              </div>
            </section>
          )}

          {subView === 'receber' && (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <KpiCard
                title={
                  isApexReceivablesPortfolio
                    ? 'Recebíveis de clientes em aberto'
                    : 'Contas a Receber em aberto'
                }
                value={brl(sumRemaining(openR))}
                subtitle={
                  openIntercompanyR.length > 0
                    ? `${openR.length} conta(s) de clientes · + ${brl(sumRemaining(openIntercompanyR))} op. interna APEX`
                    : `${openR.length} conta(s) a receber`
                }
                accentColor="#0E7A4F"
              />
              <KpiCard
                title="Contas a Receber em atraso"
                value={brl(sumRemaining(overdueR))}
                subtitle={`${overdueR.length} conta(s) vencida(s)`}
                accentColor="#B86E00"
              />
              <KpiCard
                title={`Receita recebida em ${monthLabel(currentMonth)}`}
                value={brl(receivedMonth)}
                subtitle={
                  receivedIntercompanyMonth > 0
                    ? `receita de clientes · + ${brl(receivedIntercompanyMonth)} op. interna`
                    : isApexReceivablesPortfolio
                      ? 'receitas da APEX realizadas no mês'
                      : 'entradas realizadas no mês'
                }
                accentColor="#0B1F40"
              />
            </div>
          )}

          {subView === 'pagar' && (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <KpiCard
                title="Contas a Pagar em aberto"
                value={brl(sumRemaining(openP))}
                subtitle={`${openP.length} conta(s) a pagar`}
                accentColor="#B03A2E"
              />
              <KpiCard
                title="Contas a Pagar em atraso"
                value={brl(sumRemaining(overdueP))}
                subtitle={`${overdueP.length} conta(s) vencida(s)`}
                accentColor="#B86E00"
              />
              <KpiCard
                title={`Pago em ${monthLabel(currentMonth)}`}
                value={brl(paidMonth)}
                subtitle="saídas realizadas no mês"
                accentColor="#C9A23A"
              />
            </div>
          )}

          {subView === 'planos' && (
            <PlansAndContractsWorkspace
              state={state}
              activeClientId={activeClientId}
              canDelete={canDelete}
              today={today}
              onOpenClientContracts={onOpenClientContracts}
              onSelectContractParcels={onSelectContractParcels}
              onRequestSignature={(contract) => setRequestSigContract(contract)}
              onOpenCertSignature={openCertSignatureForContract}
              onCompleteSignature={(contract) => setCompleteSigContract(contract)}
              onOpenSignatureAudit={(contract) => setAuditSigContract(contract)}
              onUpdateState={onUpdateState}
              onPreviewFile={onPreviewFile}
              onNotify={onNotify}
            />
          )}

          {subView === 'conciliacao' && (
            <MasterFinancialReconciliationPanel
              state={state}
              onOpenClientArea={onOpenClientArea}
            />
          )}

          {subView !== 'planos' &&
            subView !== 'conciliacao' &&
            renderLedger(subView === 'receber' ? 'r' : 'p')}
        </>
      )}

      {/* Create/Edit Ledger Entry Modal */}
      <Modal
        open={entryModal.open}
        title={
          (entryModal.editing ? 'Editar' : 'Nova') +
          (entryModal.tipo === 'r' ? ' conta a receber' : ' conta a pagar')
        }
        onClose={() => setEntryModal({ open: false, tipo: 'r' })}
        maxWidthClass="max-w-2xl"
      >
        <form onSubmit={handleSaveEntry} className="space-y-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#D4A437]/30 bg-[#FAFBFD] dark:bg-[#0D1A2E] px-3 py-2">
            <div className="min-w-0">
              <p className="text-xs font-extrabold text-[#0B1F40] dark:text-[#F1F3F8]">
                Lançamento financeiro por voz
              </p>
              <p className="text-[11px] text-[#4B5A73] dark:text-[#B3BFD3]">
                Dite descrição, valor, vencimento, forma de pagamento e cliente/fornecedor.
              </p>
            </div>
            <VoiceFormButton
              context={entryVoiceContext}
              onApplyValues={handleApplyEntryVoice}
              sessionKey={entryModal.editing?.id || `novo-lancamento-${entryModal.tipo}`}
              compact
              onNotify={onNotify}
              exampleHint={
                entryModal.tipo === 'r'
                  ? 'Lance uma conta a receber de honorários contábeis no valor de mil e quinhentos reais, vencimento dia 15 deste mês, via PIX.'
                  : 'Lance uma conta a pagar de energia elétrica para Enel no valor de quatrocentos e oitenta reais, vencimento amanhã, por boleto.'
              }
            />
          </div>

          {/* Locked Individual Company Context — Zero Cross-Company Leakage */}
          {activeClientObj && !(entryModal.tipo === 'r' && isApexReceivablesPortfolio) && (
            <div
              data-testid="finance-entry-locked-company"
              className="rounded-xl border border-[#DCE5F2] dark:border-[#243756] bg-[#F4F7FC] dark:bg-[#0A1424] px-3 py-2 flex items-center justify-between gap-2.5"
            >
              <div className="flex items-center gap-2 min-w-0 text-xs">
                <Lock className="h-3.5 w-3.5 text-[#8A6512] dark:text-[#E5BD59] shrink-0" aria-hidden="true" />
                <span className="font-bold text-[#4A5E7A] dark:text-[#9DB2CE] shrink-0">
                  Empresa titular:
                </span>
                <span className="font-extrabold text-[#0A1D3B] dark:text-[#F1F5FB] truncate">
                  {activeClientObj.codigo ? `${activeClientObj.codigo} · ` : ''}
                  {activeClientObj.nome}
                </span>
              </div>
              <span className="text-[11px] text-[#4B5A73] dark:text-[#9DB2CE] shrink-0">
                * obrigatórios
              </span>
            </div>
          )}

          {/* Primary Financial Identification */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <label className="sm:col-span-2 block text-xs font-bold">
              Descrição *
              <input
                type="text"
                required
                data-testid="finance-entry-desc"
                value={fDesc}
                onChange={(e) => setFDesc(e.target.value)}
                placeholder={
                  entryModal.tipo === 'r'
                    ? 'Ex.: Mensalidade contábil – Competência atual'
                    : 'Ex.: Aluguel do escritório / Licença de software'
                }
                className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal"
              />
            </label>

            <label className="block text-xs font-bold">
              Categoria
              <select
                data-testid="finance-entry-category"
                value={fCategoria}
                onChange={(e) => setFCategoria(e.target.value)}
                className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal"
              >
                {(entryModal.tipo === 'r'
                  ? FINANCE_RECEIVABLE_CATEGORIES
                  : FINANCE_PAYABLE_CATEGORIES
                ).map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <label className="block text-xs font-bold">
              Valor (R$) *
              <input
                type="number"
                required
                min="0.01"
                step="0.01"
                data-testid="finance-entry-value"
                value={fValor}
                onChange={(e) => setFValor(e.target.value)}
                placeholder="Ex.: 1500.00"
                className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-mono-num font-normal"
              />
            </label>
            <label className="block text-xs font-bold">
              Vencimento *
              <input
                type="date"
                required
                data-testid="finance-entry-due"
                value={fVenc}
                onChange={(e) => setFVenc(e.target.value)}
                className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal"
              />
            </label>
          </div>

          <PaymentMethodField
            label="Forma de pagamento prevista"
            method={fForma}
            onMethodChange={setFForma}
            pixType={fPixTipo}
            onPixTypeChange={setFPixTipo}
            pixKey={fPixChave}
            onPixKeyChange={setFPixChave}
            provider={state.config.prest}
            issuerClient={activeClientObj || undefined}
            testIdPrefix="finance-entry-payment"
          />

          {/* Registered Client Selector + Payer/Supplier Complete Fields */}
          <div className="rounded-xl border border-[#DCE5F2] dark:border-[#22314D] bg-[#FAFBFD] dark:bg-[#0A1424]/70 p-3.5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] font-extrabold uppercase tracking-wider text-[#4A5E7A] dark:text-[#9DB2CE]">
                {entryModal.tipo === 'r'
                  ? 'Cliente / Pagador'
                  : 'Fornecedor / Favorecido'}
              </span>
              {state.c.length > 0 && (
                <span className="text-[11px] text-[#5A6D88] dark:text-[#8FA4C2]">
                  Selecione um cliente já cadastrado ou informe manualmente
                </span>
              )}
            </div>

            {state.c.length > 0 && (
              <label className="block text-xs font-bold">
                Selecionar cliente já cadastrado
                <select
                  data-testid="finance-entry-client-picker"
                  value={fSelectedClientId}
                  onChange={(e) => handleSelectRegisteredClientForEntry(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-[#D4A437]/50 bg-white dark:bg-[#0D1B33] px-3 py-2 text-sm font-normal"
                >
                  <option value="">
                    — Preencher manualmente ou escolher da base de clientes —
                  </option>
                  {state.c.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.codigo ? `${c.codigo} · ` : ''}
                      {c.nome}
                      {c.doc ? ` · ${c.doc}` : ''}
                      {entryModal.tipo === 'r' && isSelfOfficeClient(c)
                        ? ' (Operação interna · Empresa ↔ Escritório)'
                        : ''}
                    </option>
                  ))}
                </select>
              </label>
            )}

            {entryModal.tipo === 'r' ? (
              <div className="space-y-2.5">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <label className="block text-xs font-bold">
                    Nome / Razão Social do pagador
                    <input
                      type="text"
                      data-testid="finance-entry-payer-name"
                      value={fAvulsoNome}
                      onChange={(e) => setFAvulsoNome(e.target.value)}
                      placeholder="Ex.: Nome do pagador / tomador do serviço"
                      className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#0D1B33] px-3 py-2 text-sm font-normal"
                    />
                  </label>
                  <TypedDocumentInput
                    compact
                    label={fAvulsoDocType === 'cnpj' ? 'CNPJ do pagador' : 'CPF do pagador'}
                    docType={fAvulsoDocType}
                    onDocTypeChange={(next) => {
                      if (next === 'cnpj' || next === 'cpf') setFAvulsoDocType(next);
                    }}
                    allowedTypes={['cpf', 'cnpj']}
                    value={fAvulsoDoc}
                    onChange={setFAvulsoDoc}
                    inputBgClass="bg-white dark:bg-[#0D1B33]"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <TypedPhoneInput
                    compact
                    label="Telefone / WhatsApp"
                    phoneKind={fAvulsoPhoneKind}
                    onPhoneKindChange={setFAvulsoPhoneKind}
                    value={fAvulsoTel}
                    onChange={setFAvulsoTel}
                    inputBgClass="bg-white dark:bg-[#0D1B33]"
                  />
                  <label className="block text-xs font-bold">
                    E-mail do pagador
                    <input
                      type="email"
                      value={fAvulsoEmail}
                      onChange={(e) => setFAvulsoEmail(e.target.value)}
                      placeholder="financeiro@cliente.com.br"
                      className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#0D1B33] px-3 py-2 text-sm font-normal"
                    />
                  </label>
                </div>

                <AddressFields
                  value={fAvulsoAddr}
                  onChange={setFAvulsoAddr}
                  compact
                  showSummaryPreview
                  title="Endereço do pagador (usado em recibos)"
                  inputBgClass="bg-white dark:bg-[#0D1B33]"
                />
              </div>
            ) : (
              <div className="space-y-2.5">
                {(state.suppliers || []).filter(
                  (s) => !activeClientObj || !s.cli || s.cli === activeClientObj.id,
                ).length > 0 && (
                  <label className="block text-xs font-bold">
                    Selecionar fornecedor cadastrado
                    <select
                      data-testid="finance-entry-supplier-picker"
                      value={fSelectedSupplierId}
                      onChange={(e) => {
                        const supId = e.target.value;
                        setFSelectedSupplierId(supId);
                        const sup = (state.suppliers || []).find((s) => s.id === supId);
                        if (!sup) return;
                        setFForn(sup.razaoSocial);
                        setFFornDocType(sup.tipoPessoa === 'pf' ? 'cpf' : 'cnpj');
                        setFFornDoc(sup.documento || '');
                        const phone = sup.telefone || sup.whatsapp || '';
                        const pk = detectPhoneKind(phone);
                        setFFornPhoneKind(pk);
                        setFFornTel(phone ? formatBrPhone(phone, pk) : '');
                        setFFornEmail(sup.emailFinanceiro || sup.email || '');
                        setFFornAddr(resolveAddressForEdit(sup.enderecoDetalhado, sup.endereco));
                        if (sup.dadosBancarios?.formaPagamentoPadrao) {
                          setFForma(sup.dadosBancarios.formaPagamentoPadrao);
                        }
                        if (sup.dadosBancarios?.pixChave) {
                          setFPixTipo(normalizePixKeyType(sup.dadosBancarios.pixTipo || 'cnpj'));
                          setFPixChave(sup.dadosBancarios.pixChave);
                        }
                        if (sup.dadosFiscais?.centroCustoPadrao && !fCentroCusto) {
                          setFCentroCusto(sup.dadosFiscais.centroCustoPadrao);
                        }
                      }}
                      className="mt-1 w-full rounded-xl border border-[#0D9488]/45 bg-white dark:bg-[#0D1B33] px-3 py-2 text-sm font-normal"
                    >
                      <option value="">
                        — Preencher manualmente ou escolher da base de fornecedores —
                      </option>
                      {(state.suppliers || [])
                        .filter((s) => !activeClientObj || !s.cli || s.cli === activeClientObj.id)
                        .map((sup) => (
                          <option key={sup.id} value={sup.id}>
                            {sup.codigo} · {sup.razaoSocial}
                            {sup.documento ? ` · ${sup.documento}` : ''}
                          </option>
                        ))}
                    </select>
                  </label>
                )}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <label className="block text-xs font-bold">
                    Nome / Razão Social do fornecedor *
                    <input
                      type="text"
                      required
                      data-testid="finance-entry-supplier-name"
                      value={fForn}
                      onChange={(e) => setFForn(e.target.value)}
                      placeholder="Ex.: Imobiliária Central, Energia S/A"
                      className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#0D1B33] px-3 py-2 text-sm font-normal"
                    />
                  </label>
                  <TypedDocumentInput
                    compact
                    label={fFornDocType === 'cnpj' ? 'CNPJ do fornecedor' : 'CPF do fornecedor'}
                    docType={fFornDocType}
                    onDocTypeChange={(next) => {
                      if (next === 'cnpj' || next === 'cpf') setFFornDocType(next);
                    }}
                    allowedTypes={['cnpj', 'cpf']}
                    value={fFornDoc}
                    onChange={setFFornDoc}
                    inputBgClass="bg-white dark:bg-[#0D1B33]"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <TypedPhoneInput
                    compact
                    label="Telefone do fornecedor"
                    phoneKind={fFornPhoneKind}
                    onPhoneKindChange={setFFornPhoneKind}
                    value={fFornTel}
                    onChange={setFFornTel}
                    inputBgClass="bg-white dark:bg-[#0D1B33]"
                  />
                  <label className="block text-xs font-bold">
                    E-mail do fornecedor
                    <input
                      type="email"
                      value={fFornEmail}
                      onChange={(e) => setFFornEmail(e.target.value)}
                      placeholder="cobranca@fornecedor.com.br"
                      className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#0D1B33] px-3 py-2 text-sm font-normal"
                    />
                  </label>
                </div>

                <AddressFields
                  value={fFornAddr}
                  onChange={setFFornAddr}
                  compact
                  showSummaryPreview
                  title="Endereço do fornecedor"
                  inputBgClass="bg-white dark:bg-[#0D1B33]"
                />
              </div>
            )}
          </div>

          {/* Document, Competence, Cost Center & Recurrence */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <label className="block text-xs font-bold">
              Nº Documento / NF / Boleto
              <input
                type="text"
                data-testid="finance-entry-docref"
                value={fDocRef}
                onChange={(e) => setFDocRef(e.target.value)}
                placeholder="Ex.: NF-00412"
                className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-mono-num font-normal"
              />
            </label>
            <label className="block text-xs font-bold">
              Competência
              <input
                type="month"
                value={fCompetencia}
                onChange={(e) => setFCompetencia(e.target.value)}
                className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal"
              />
            </label>
            <label className="block text-xs font-bold">
              Centro de custo
              <input
                type="text"
                value={fCentroCusto}
                onChange={(e) => setFCentroCusto(e.target.value)}
                placeholder="Ex.: Operacional, Administrativo"
                className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal"
              />
            </label>
          </div>

          {!entryModal.editing && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-end">
              <label className="block text-xs font-bold">
                Repetir mensalmente
                <select
                  value={fRepeat}
                  onChange={(e) => {
                    setFRepeat(e.target.value);
                    if (e.target.value !== '1') setFAlreadySettled(false);
                  }}
                  className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal"
                >
                  <option value="1">Não repetir (lançamento único)</option>
                  <option value="2">2 parcelas mensais</option>
                  <option value="3">3 parcelas mensais</option>
                  <option value="6">6 parcelas mensais</option>
                  <option value="12">12 parcelas mensais</option>
                </select>
              </label>

              {fRepeat === '1' && (
                <div className="rounded-xl border border-[#DCE5F2] dark:border-[#22314D] bg-[#F4F7FC] dark:bg-[#0A1424] px-3 py-2 space-y-2">
                  <label className="inline-flex items-center gap-2 text-xs font-bold text-[#0A1D3B] dark:text-[#F1F5FB] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={fAlreadySettled}
                      onChange={(e) => setFAlreadySettled(e.target.checked)}
                      className="rounded border-[#CBD5E1]"
                    />
                    {entryModal.tipo === 'r'
                      ? 'Já recebido (quitar ao salvar)'
                      : 'Já pago (quitar ao salvar)'}
                  </label>
                  {fAlreadySettled && (
                    <input
                      type="date"
                      aria-label="Data da quitação"
                      value={fSettledDate}
                      onChange={(e) => setFSettledDate(e.target.value)}
                      className="w-full rounded-lg border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#0D1B33] px-2.5 py-1 text-xs font-normal"
                    />
                  )}
                </div>
              )}
            </div>
          )}

          <label className="block text-xs font-bold">
            Observações internas
            <textarea
              rows={2}
              value={fObs}
              onChange={(e) => setFObs(e.target.value)}
              placeholder="Detalhes adicionais, condições de pagamento ou referência bancária..."
              className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal"
            />
          </label>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setEntryModal({ open: false, tipo: 'r' })}
              className="px-4 py-2 text-sm font-bold rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F1F3F9] dark:bg-[#17263F] cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              data-testid="finance-entry-submit"
              className="px-4 py-2 text-sm font-bold rounded-xl bg-[#0B1F40] dark:bg-[#D4A437] text-white dark:text-[#1A1305] cursor-pointer"
            >
              {entryModal.editing ? 'Salvar alterações' : 'Salvar conta'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Settle / Receipt Modal */}
      <Modal
        open={Boolean(settleEntry)}
        title={
          settleEntry
            ? sConfirmStep
              ? 'Confirmar baixa da conta'
              : `${settleEntry.tipo === 'r' ? 'Dar baixa' : 'Pagar'} – ${settleEntry.desc}`
            : ''
        }
        onClose={() => {
          setSettleEntry(null);
          setSConfirmStep(false);
        }}
        maxWidthClass="max-w-lg"
      >
        {settleEntry && (() => {
          const paidAlready = getEntryPaidAmount(settleEntry);
          const remaining = getEntryRemainingAmount(settleEntry);
          const realized = getEntryRealizedEntries(settleEntry);
          const enteredNum = roundCurrency(Number(sValor));
          const remainingAfter = Math.max(0, roundCurrency(remaining - enteredNum));
          const isPayable = settleEntry.tipo === 'p';
          const ownerForSig = isPayable
            ? (settleEntry.cli ? state.c.find((c) => c.id === settleEntry.cli) : null) ||
              effectivePayableOwner
            : selfOfficeClient;
          const companyLabel =
            ownerForSig?.nome || state.config.prest.nome || 'APEX Inteligência Empresarial';
          const counterpartyLabel = isPayable
            ? settleEntry.forn || 'Fornecedor não informado'
            : settleEntry.cli
              ? getClientName(state.c, settleEntry.cli)
              : settleEntry.avulsoPagador?.nome || 'Pagador avulso';

          const signParts: string[] = [];
          if (sSigningSelection.useManualSignature) signParts.push('assinatura manual');
          if (sSigningSelection.useDigitalCertificate) signParts.push('certificado digital A1');

          if (sConfirmStep) {
            return (
              <SettlementConfirmationStep
                direction={isPayable ? 'pagamento' : 'recebimento'}
                companyName={companyLabel}
                description={settleEntry.desc}
                counterpartyName={counterpartyLabel}
                amount={enteredNum}
                date={sDate}
                forma={sMethod}
                remainingAfter={remainingAfter}
                willGenerateReceipt={sGenerateReceipt}
                signingLabel={signParts.join(' + ') || undefined}
                onBack={() => setSConfirmStep(false)}
                onConfirm={handleExecuteConfirmedSettle}
              />
            );
          }

          return (
            <form onSubmit={handleRequestSettleConfirmation} className="space-y-3">
              <div className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] p-3 text-xs space-y-1">
                <div className="font-bold text-[#0B1F40] dark:text-[#F1F3F8]">
                  {counterpartyLabel} · vence em {formatDate(settleEntry.venc)}
                </div>
                <div className="flex flex-wrap gap-x-4 gap-y-1 text-[#4B5A73] dark:text-[#B3BFD3] font-mono-num">
                  <span>
                    Valor total: <strong className="text-[#0B1F40] dark:text-[#F1F3F8]">{brl(settleEntry.valor)}</strong>
                  </span>
                  {paidAlready > 0 && (
                    <span>
                      Já baixado: <strong className="text-[#0E7A4F] dark:text-[#4CC38A]">{brl(paidAlready)}</strong>
                    </span>
                  )}
                  <span>
                    Saldo restante:{' '}
                    <strong className="text-[#8C6A12] dark:text-[#D4A437]">{brl(remaining)}</strong>
                  </span>
                </div>
              </div>

              {realized.length > 0 && (
                <div className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] p-2.5 text-xs space-y-1">
                  <div className="font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
                    Baixas anteriores ({realized.length})
                  </div>
                  <div className="divide-y divide-[#E0E4EC] dark:divide-[#22314D]">
                    {realized.map((b) => (
                      <div key={b.id} className="flex items-center justify-between py-1 font-mono-num">
                        <span>
                          {formatDate(b.data)} · {b.forma || '—'}
                        </span>
                        <span className="font-bold">{brl(b.valor)}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <label className="block text-xs font-bold">
                {settleEntry.tipo === 'r' ? 'Valor a receber (R$) *' : 'Valor a pagar (R$) *'}
                <input
                  type="number"
                  required
                  min="0.01"
                  max={remaining > 0 ? remaining : settleEntry.valor}
                  step="0.01"
                  value={sValor}
                  onChange={(e) => setSValor(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-mono-num font-bold"
                />
                <span className="mt-1 block font-normal text-[11px] text-[#4B5A73] dark:text-[#B3BFD3]">
                  {enteredNum <= 0
                    ? 'Informe um valor maior que zero.'
                    : enteredNum > remaining
                      ? `Valor excede o saldo restante (${brl(remaining)}).`
                      : remainingAfter > 0
                        ? `Baixa parcial — restará ${brl(remainingAfter)} em aberto.`
                        : 'Quitação total do saldo em aberto.'}
                </span>
              </label>

              <div className="grid grid-cols-2 gap-3">
                <label className="block text-xs font-bold">
                  {settleEntry.tipo === 'r' ? 'Data do recebimento *' : 'Data do pagamento *'}
                  <input
                    type="date"
                    required
                    value={sDate}
                    onChange={(e) => setSDate(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal"
                  />
                </label>

                <label className="block text-xs font-bold">
                  {settleEntry.tipo === 'r' ? 'Forma de recebimento *' : 'Forma de pagamento *'}
                  <select
                    value={sMethod}
                    onChange={(e) => setSMethod(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal"
                  >
                    {PAYMENT_METHODS.map((pm) => (
                      <option key={pm} value={pm}>
                        {pm}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <label className="block text-xs font-bold">
                Observações do recibo / baixa (opcional)
                <textarea
                  rows={2}
                  value={sNotes}
                  onChange={(e) => setSNotes(e.target.value)}
                  placeholder="Ex.: Referente à quitação da mensalidade / fatura."
                  className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal"
                />
              </label>

              {/* Receipt & Signature Option */}
              <div className="rounded-xl border border-[#DCE5F2] dark:border-[#22314D] bg-[#FAFBFD] dark:bg-[#0B172B] p-3 space-y-2.5">
                <label className="flex items-start gap-2.5 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    data-testid="finance-settle-generate-receipt-checkbox"
                    checked={sGenerateReceipt}
                    onChange={(e) => setSGenerateReceipt(e.target.checked)}
                    className="mt-0.5 h-4 w-4 rounded accent-[#0E7A4F] cursor-pointer shrink-0"
                  />
                  <div className="min-w-0">
                    <div className="text-xs font-extrabold text-[#0B1F40] dark:text-[#F1F3F8]">
                      Gerar recibo para visualizar e assinar após confirmar a baixa
                    </div>
                    <p className="text-[11px] text-[#4B5A73] dark:text-[#9EB0CC]">
                      Emite o recibo numerado com opções de assinatura manual, certificado A1/A3, visualização em tela e download em PDF.
                    </p>
                  </div>
                </label>

                {sGenerateReceipt && (
                  <DocumentSigningOptionsPanel
                    company={ownerForSig}
                    provider={state.config.prest}
                    value={sSigningSelection}
                    onChange={setSSigningSelection}
                    title="Opções de assinatura do recibo"
                    compact
                    testIdPrefix="finance-settle-sign"
                    onNotify={onNotify}
                  />
                )}
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => {
                    setSettleEntry(null);
                    setSConfirmStep(false);
                  }}
                  className="px-4 py-2 text-sm font-bold rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F1F3F9] dark:bg-[#17263F] cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  data-testid="finance-settle-continue-btn"
                  className="px-4 py-2 text-sm font-bold rounded-xl bg-[#0B1F40] dark:bg-[#D4A437] text-white dark:text-[#1A1305] cursor-pointer"
                >
                  Continuar para confirmação
                </button>
              </div>
            </form>
          );
        })()}
      </Modal>

      <SettlementReceiptModal
        open={Boolean(receiptModalState)}
        state={state}
        context={receiptModalState?.context || null}
        justSettled={receiptModalState?.justSettled}
        initialSelection={receiptModalState?.initialSelection}
        onClose={() => setReceiptModalState(null)}
        onUpdateState={onUpdateState}
        onPreviewFile={onPreviewFile}
        onNotify={onNotify}
      />

      {/* Partial Settlements History Modal */}
      <Modal
        open={Boolean(historyEntry)}
        title={historyEntry ? `Histórico de baixas – ${historyEntry.desc}` : ''}
        onClose={() => setHistoryEntryId(null)}
        maxWidthClass="max-w-2xl"
      >
        {historyEntry && (() => {
          const realized = getEntryRealizedEntries(historyEntry);
          const paid = getEntryPaidAmount(historyEntry);
          const remaining = getEntryRemainingAmount(historyEntry);
          const isRec = historyEntry.tipo === 'r';

          return (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] p-3 text-xs">
                <div>
                  <div className="font-bold text-[#0B1F40] dark:text-[#F1F3F8]">
                    {isRec
                      ? historyEntry.cli
                        ? getClientName(state.c, historyEntry.cli)
                        : historyEntry.avulsoPagador?.nome || 'Pagador avulso'
                      : historyEntry.forn || 'Fornecedor não informado'}
                  </div>
                  <div className="text-[#4B5A73] dark:text-[#B3BFD3] font-mono-num mt-0.5">
                    Total: {brl(historyEntry.valor)} · Baixado:{' '}
                    <strong className="text-[#0E7A4F] dark:text-[#4CC38A]">{brl(paid)}</strong> · Restante:{' '}
                    <strong className="text-[#8C6A12] dark:text-[#D4A437]">{brl(remaining)}</strong>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {remaining > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        const target = historyEntry;
                        setHistoryEntryId(null);
                        openSettleDialog(target);
                      }}
                      className="rounded-lg bg-[#0B1F40] dark:bg-[#D4A437] text-white dark:text-[#1A1305] px-3 py-1.5 text-xs font-bold cursor-pointer"
                    >
                      + Nova baixa
                    </button>
                  )}
                </div>
              </div>

              {realized.length ? (
                <div className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] overflow-x-auto">
                  <table className="w-full text-sm border-collapse">
                    <thead>
                      <tr className="bg-[#F1F3F9] dark:bg-[#17263F] text-left text-xs font-bold uppercase tracking-wider text-[#4B5A73] dark:text-[#B3BFD3]">
                        <th className="px-3 py-2">Data</th>
                        <th className="px-3 py-2">Forma</th>
                        <th className="px-3 py-2">Baixado por</th>
                        <th className="px-3 py-2 text-right">Valor</th>
                        <th className="px-3 py-2 text-right">Ações</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E0E4EC] dark:divide-[#22314D]">
                      {realized.map((b) => (
                        <tr key={b.id}>
                          <td className="px-3 py-2 font-mono-num whitespace-nowrap">{formatDate(b.data)}</td>
                          <td className="px-3 py-2">{b.forma || '—'}</td>
                          <td className="px-3 py-2 text-xs font-semibold text-[#0B1F40] dark:text-[#F1F5FB]">
                            {b.baixadoPor || historyEntry.baixadoPor || '—'}
                          </td>
                          <td className="px-3 py-2 text-right font-mono-num font-bold">{brl(b.valor)}</td>
                          <td className="px-3 py-2 text-right whitespace-nowrap space-x-3">
                            <button
                              type="button"
                              onClick={() => openReceiptModalForLedger(historyEntry, b)}
                              className="inline-flex items-center gap-0.5 text-xs font-bold text-[#0E7A4F] dark:text-[#4CC38A] hover:underline cursor-pointer"
                            >
                              <ReceiptText className="h-3 w-3" aria-hidden="true" />
                              Visualizar Recibo
                            </button>
                            <button
                              type="button"
                              onClick={() => handleRemovePartial(historyEntry, b.id)}
                              className="text-xs font-bold text-[#B03A2E] dark:text-[#F07B6E] hover:underline cursor-pointer"
                            >
                              Estornar
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="text-sm text-center py-4 text-[#4B5A73] dark:text-[#B3BFD3]">
                  Nenhuma baixa registrada neste lançamento.
                </p>
              )}

              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => setHistoryEntryId(null)}
                  className="px-4 py-2 text-sm font-bold rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F1F3F9] dark:bg-[#17263F] cursor-pointer"
                >
                  Fechar
                </button>
              </div>
            </div>
          );
        })()}
      </Modal>



      {(() => {
        const buildContractSigCtx = (m: Contract | null): SignatureContractContext | null => {
          if (!m) return null;
          const cli = state.c.find((c) => c.id === m.cli);
          const plan = state.pl.find((p) => p.id === m.pl);
          return {
            id: m.id,
            contractRef: `CT-MENS-${m.id.slice(-6).toUpperCase()}`,
            contractTitle: m.desc || `Contrato do Plano — ${plan?.nome || 'Mensalidade'}`,
            clientId: m.cli,
            clientName: getClientName(state.c, m.cli),
            clientDoc: cli?.doc,
            client: cli,
            existingSignature: m.assinaturaDigital,
          };
        };

        const countProtocols = () =>
          (state.generatedContracts || []).filter((c) => Boolean(c.assinaturaDigital?.protocolo)).length +
          (state.m || []).filter((c) => Boolean(c.assinaturaDigital?.protocolo)).length;

        const handleRequestContractSig = (payload: {
          signerName: string;
          signerDoc: string;
          signerEmail: string;
          signerTel: string;
          message: string;
        }) => {
          if (!requestSigContract) return;
          try {
            const requested = createDigitalSignatureRequest({
              existingProtocolCount: countProtocols(),
              requestedBy: state.config.prest.contador || 'Administrador',
              signerName: payload.signerName,
              signerDoc: payload.signerDoc,
              signerEmail: payload.signerEmail,
              signerTel: payload.signerTel,
              message: payload.message,
              protocolOverride: requestSigContract.assinaturaDigital?.protocolo,
              tokenOverride: requestSigContract.assinaturaDigital?.token,
            });
            const targetId = requestSigContract.id;
            const clientLabel = getClientName(state.c, requestSigContract.cli);
            onUpdateState(
              (prev) => ({
                ...prev,
                m: prev.m.map((item) =>
                  item.id === targetId ? { ...item, assinaturaDigital: requested } : item,
                ),
              }),
              `Solicitou assinatura digital do contrato mensal de ${clientLabel} (Protocolo ${requested.protocolo})`,
            );
            setRequestSigContract(null);
            onNotify(
              `Solicitação de assinatura digital (${requested.protocolo}) criada para ${requested.signatarioNome}.`,
              true,
            );
          } catch (err) {
            onNotify(err instanceof Error ? err.message : 'Erro ao solicitar assinatura.');
          }
        };

        const handleCompleteContractSig = async (payload: {
          signerName: string;
          signerDoc: string;
          signerEmail: string;
          signerIp: string;
          signedAtIso: string;
          userAgent: string;
          consentAccepted: boolean;
        }) => {
          const ctx = buildContractSigCtx(completeSigContract);
          if (!completeSigContract || !ctx) return;
          setSigBusy(true);
          try {
            const docId = uid();
            const provisionalProtocol =
              completeSigContract.assinaturaDigital?.protocolo ||
              `ASS-${payload.signedAtIso.slice(0, 4)}-${String(countProtocols() + 1).padStart(4, '0')}`;
            const completed = await completeDigitalSignatureRecord(
              completeSigContract.assinaturaDigital,
              {
                contractRef: ctx.contractRef,
                contractTitle: ctx.contractTitle,
                clientId: ctx.clientId,
                clientName: ctx.clientName,
                signerName: payload.signerName,
                signerDoc: payload.signerDoc,
                signerEmail: payload.signerEmail,
                signerIp: payload.signerIp,
                signedAtIso: payload.signedAtIso,
                userAgent: payload.userAgent,
                consentAccepted: payload.consentAccepted,
                requestedByFallback: state.config.prest.contador || 'Administrador',
                existingProtocolCount: countProtocols(),
                auditDocId: docId,
                auditDocName: `Auditoria-Assinatura-${provisionalProtocol}.pdf`,
              },
            );

            const { blob, filename } = await generateDigitalSignatureAuditPdf({
              provider: state.config.prest,
              contractRef: ctx.contractRef,
              contractTitle: ctx.contractTitle,
              clientName: ctx.clientName,
              clientDoc: ctx.clientDoc,
              record: completed,
            });

            const finalRecord = { ...completed, auditDocName: filename };
            const aid = `sigaud-${uid()}`;
            const stored = await storeUploadedBlob(aid, blob);
            const preferredDocType = (state.tp || []).some((t) => t.id === 'altcontratual')
              ? 'altcontratual'
              : 'outros';
            const auditDocItem = buildSignatureAuditDocumentItem({
              docId,
              clientId: ctx.clientId,
              contractRef: ctx.contractRef,
              contractTitle: ctx.contractTitle,
              record: finalRecord,
              aid: stored.aid,
              url: stored.url,
              sizeBytes: stored.sizeBytes,
              preferredDocTypeId: preferredDocType,
            });

            const targetId = completeSigContract.id;
            onUpdateState(
              (prev) => ({
                ...prev,
                m: prev.m.map((item) =>
                  item.id === targetId ? { ...item, assinaturaDigital: finalRecord } : item,
                ),
                d: [...prev.d, auditDocItem],
              }),
              `Registrou assinatura digital do contrato mensal de ${ctx.clientName} por ${finalRecord.signatarioNome} (IP ${finalRecord.signatarioIp} · Protocolo ${finalRecord.protocolo}) e vinculou auditoria ao cliente`,
            );

            if (onSyncFileToClientDrive && ctx.clientId) {
              void onSyncFileToClientDrive({
                clientId: ctx.clientId,
                filename,
                blob,
                description: auditDocItem.desc || `Auditoria de Assinatura Digital ${finalRecord.protocolo}`,
                onSynced: (driveFile) => {
                  onUpdateState((prev) => ({
                    ...prev,
                    d: prev.d.map((d) =>
                      d.id === docId
                        ? { ...d, driveFileId: driveFile.id, driveWebViewLink: driveFile.webViewLink }
                        : d,
                    ),
                  }));
                },
              });
            }

            setCompleteSigContract(null);
            onNotify(
              `Assinatura digital concluída (${finalRecord.protocolo} · IP ${finalRecord.signatarioIp}). Documento de auditoria vinculado ao cliente.`,
              true,
            );
          } catch (err) {
            onNotify(err instanceof Error ? err.message : 'Não foi possível concluir a assinatura digital.');
          } finally {
            setSigBusy(false);
          }
        };

        const handleDownloadContractAuditPdf = async () => {
          const ctx = buildContractSigCtx(auditSigContract);
          if (!ctx || !ctx.existingSignature) return;
          const { blob, filename } = await generateDigitalSignatureAuditPdf({
            provider: state.config.prest,
            contractRef: ctx.contractRef,
            contractTitle: ctx.contractTitle,
            clientName: ctx.clientName,
            clientDoc: ctx.clientDoc,
            record: ctx.existingSignature,
          });
          await triggerDownload(filename, blob);
        };

        const handleCompleteCertSigContract = async (result: DocumentSignatureCompletionPayload) => {
          const activeContract = certSigModal?.contract || null;
          const ctx = buildContractSigCtx(activeContract);
          if (!activeContract || !ctx) return;

          const signedAid = `sigpdf-${uid()}`;
          const storedSigned = await storeUploadedBlob(signedAid, result.signedPdfBlob);
          const signedDocId = uid();

          const auditAid = `sigaud-${uid()}`;
          const storedAudit = await storeUploadedBlob(auditAid, result.auditPdfBlob);
          const auditDocId = uid();

          const preferredDocType = (state.tp || []).some((t) => t.id === 'altcontratual')
            ? 'altcontratual'
            : 'outros';
          const methodLabel =
            result.method === 'a1' ? 'Certificado A1 (Automático)' : 'Token / Cartão A3';
          const finalRecord = {
            ...result.auditRecord,
            auditDocId,
            auditDocName: result.auditFileName,
          };

          const signedDocItem = {
            id: signedDocId,
            cli: ctx.clientId,
            nome: result.signedFileName,
            aid: storedSigned.aid,
            url: storedSigned.url,
            tam: storedSigned.sizeBytes,
            cat: 'doc' as const,
            tp: preferredDocType,
            dir: 'e' as const,
            ref: ctx.contractRef,
            desc: `Contrato do Plano ${ctx.contractRef} assinado via ${methodLabel} · ${finalRecord.protocolo}`,
            data: today,
            vis: true,
            assinaturaDigital: finalRecord,
          };

          const auditDocItem = buildSignatureAuditDocumentItem({
            docId: auditDocId,
            clientId: ctx.clientId,
            contractRef: ctx.contractRef,
            contractTitle: ctx.contractTitle,
            record: finalRecord,
            aid: storedAudit.aid,
            url: storedAudit.url,
            sizeBytes: storedAudit.sizeBytes,
            preferredDocTypeId: preferredDocType,
          });

          const finalLogItem = {
            ...result.logItem,
            signedDocId,
            signedDocAid: storedSigned.aid,
            signedDocUrl: storedSigned.url,
            auditDocId,
            auditDocAid: storedAudit.aid,
            auditDocUrl: storedAudit.url,
          };

          const targetId = activeContract.id;
          onUpdateState(
            (prev) => ({
              ...prev,
              m: prev.m.map((item) =>
                item.id === targetId ? { ...item, assinaturaDigital: finalRecord } : item,
              ),
              d: [...prev.d, signedDocItem, auditDocItem],
              signedDocuments: [finalLogItem, ...(prev.signedDocuments || [])],
            }),
            `Assinou contrato mensal de ${ctx.clientName} via ${methodLabel} (${finalRecord.protocolo})`,
          );

          if (onSyncFileToClientDrive && ctx.clientId) {
            void onSyncFileToClientDrive({
              clientId: ctx.clientId,
              filename: result.signedFileName,
              blob: result.signedPdfBlob,
              description: signedDocItem.desc,
              onSynced: (driveFile) => {
                onUpdateState((prev) => ({
                  ...prev,
                  d: prev.d.map((d) =>
                    d.id === signedDocId
                      ? { ...d, driveFileId: driveFile.id, driveWebViewLink: driveFile.webViewLink }
                      : d,
                  ),
                }));
              },
            });
          }

          setCertSigModal(null);
          onNotify(
            `Contrato ${ctx.contractRef} assinado com ${methodLabel} (${finalRecord.protocolo}). PDF assinado e auditoria vinculados ao cliente.`,
            true,
          );
        };

        return (
          <>
            <RequestSignatureModal
              open={Boolean(requestSigContract)}
              context={buildContractSigCtx(requestSigContract)}
              onClose={() => setRequestSigContract(null)}
              onSubmit={handleRequestContractSig}
            />
            <CompleteSignatureModal
              open={Boolean(completeSigContract)}
              context={buildContractSigCtx(completeSigContract)}
              busy={sigBusy}
              onClose={() => setCompleteSigContract(null)}
              onConfirm={handleCompleteContractSig}
            />
            <DocumentSignerModal
              open={Boolean(certSigModal)}
              state={state}
              target={certSigModal?.target || null}
              initialMode="a1"
              onClose={() => setCertSigModal(null)}
              onCompleted={handleCompleteCertSigContract}
              onSaveA3Placement={(saved) =>
                onUpdateState(
                  (prev) => persistA3PlacementInState(prev, saved),
                  `Salvou coordenadas da assinatura A3 (Pág. ${saved.page} · X ${Math.round(saved.xPercent)}% · Y ${Math.round(saved.yPercent)}%)`,
                )
              }
              onNotify={onNotify}
            />
            <SignatureAuditDetailModal
              open={Boolean(auditSigContract)}
              context={buildContractSigCtx(auditSigContract)}
              onClose={() => setAuditSigContract(null)}
              onDownloadAuditPdf={handleDownloadContractAuditPdf}
              onCopySummary={async (text) => {
                try {
                  await navigator.clipboard.writeText(text);
                  onNotify('Evidências da assinatura digital copiadas.', true);
                } catch {
                  onNotify('Não foi possível copiar automaticamente.');
                }
              }}
            />
          </>
        );
      })()}

      <ConfirmDeleteModal
        open={Boolean(deleteTarget)}
        description={deleteTarget?.label}
        onConfirm={() => deleteTarget?.onConfirm()}
        onCancel={() => setDeleteTarget(null)}
      />

      <FinancialSendModal
        open={Boolean(sendModalPayload)}
        payload={sendModalPayload}
        onClose={() => setSendModalPayload(null)}
        onNotify={onNotify}
      />

      <UnifiedReportModal
        open={Boolean(unifiedReportKey)}
        state={state}
        reportKey={unifiedReportKey || 'fin_contas_receber'}
        context={
          activeClientObj
            ? isSelfOfficeClient(activeClientObj)
              ? 'apex_proprio'
              : 'escritorio_em_nome_cliente'
            : 'escritorio_interno'
        }
        targetClientId={activeClientId || undefined}
        allowCompanySwitch
        actorName={effectiveActorName}
        onClose={() => setUnifiedReportKey(null)}
        onUpdateState={onUpdateState}
        onPreviewFile={onPreviewFile}
        onNotify={onNotify}
      />
    </div>
  );
}
