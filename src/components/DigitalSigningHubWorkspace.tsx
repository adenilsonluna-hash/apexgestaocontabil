import { ChangeEvent, FormEvent, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  Building2,
  Calendar,
  CheckCircle2,
  Download,
  Eye,
  FileStack,
  FileText,
  FolderOpen,
  HardDriveUpload,
  KeyRound,
  Loader2,
  PenTool,
  RefreshCw,
  Save,
  Send,
  Settings2,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Upload,
  Usb,
} from 'lucide-react';
import {
  AppState,
  DigitalSignatureAuditRecord,
  DocumentItem,
  HostedA1CertificateMeta,
  SignaturePlacement,
  SignedDocumentLogItem,
} from '../types/apex';
import {
  computeExactPdfCoordinates,
  DEFAULT_A4_PAGE_DIMS_PT,
  formatSavedPlacementSummary,
  PdfPageDimensionsPt,
  persistA3PlacementInState,
} from '../utils/a3PlacementCoords';
import { resolveDocumentAccountant } from '../utils/accountants';
import { generateContractPdf } from '../utils/contractGeneratorPdf';
import {
  buildContractDocument,
  createDefaultContractFormData,
} from '../utils/contractTemplates';
import {
  buildSignatureAuditDocumentItem,
  fetchSignerNetworkMeta,
  formatSignatureTimestampBr,
  generateSignatureProtocol,
  generateSignatureToken,
} from '../utils/digitalSignature';
import { generateDigitalSignatureAuditPdf } from '../utils/digitalSignaturePdf';
import { downloadDocumentWithRecovery } from '../utils/documentRecovery';
import { matchCompanyA1Certificate } from '../utils/documentSignaturePipeline';
import { formatDate, todayIso, uid } from '../utils/format';
import { ClientDriveSyncHandler } from '../utils/googleDrive';
import {
  CertificateValidityReport,
  clampCertificateAlertDays,
  summarizeCertificateAlerts,
  validateA1Certificate,
  validateA3Certificate,
} from '../utils/certificateValidity';
import {
  blobToUint8Array,
  CERTIFICATES_UPDATED_EVENT,
  clampSignaturePlacement,
  createDemoHostedA1Certificate,
  listHostedA1Certificates,
  LocalA3BridgeProbe,
  probeLocalA3Agent,
  recordA3CertificateAuditLog,
  SIGNATURE_STAMP_SIZES,
  signPdfWithHostedA1Api,
  validateHostedA1CertificateApi,
} from '../utils/pdfSignatureStamp';
import {
  buildQuickCertificateList,
  evaluateQuickSignReadiness,
  QuickCertificateItem,
} from '../utils/quickCertificatePicker';
import {
  buildStudioSignedFilename,
  collectCompanySignableDocuments,
  STUDIO_TOKEN_A3_VALUE,
  StudioSelectableDocument,
} from '../utils/signingStudio';
import {
  applyStudioBatchSuccessToState,
  buildSimpleZipBytes,
  companyDocToBatchQueueItem,
  evaluateStudioBatchReadiness,
  executeStudioBatchSigning,
  StudioBatchExecutionResult,
  StudioBatchItemExecutionState,
  StudioBatchProgress,
  StudioBatchQueueItem,
} from '../utils/studioBatchSigning';
import {
  deleteStoredBlob,
  getUploadedBlob,
  storeUploadedBlob,
  triggerDownload,
} from '../utils/storage';
import {
  removeSignedDocumentFromState,
  saveSignedDocumentToCompanyState,
} from '../utils/signedDocumentActions';
import { useConfirmAction } from './ConfirmDialogContext';
import { CertificateValidityAlert } from './CertificateValidityAlert';
import { CertificateVaultSection } from './CertificateVaultSection';
import { PreviewTarget } from './FilePreviewModal';
import { PdfSignaturePlacementCanvas } from './PdfSignaturePlacementCanvas';
import { QuickCertificateScrollPicker } from './QuickCertificateScrollPicker';
import { SignedDocumentSendBar } from './SignedDocumentSendBar';
import { StudioBatchQueuePanel } from './StudioBatchQueuePanel';

async function computeBytesSha256Hex(bytes: Uint8Array): Promise<string> {
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const copy = new Uint8Array(bytes.byteLength);
    copy.set(bytes);
    const digest = await crypto.subtle.digest('SHA-256', copy.buffer);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  return '';
}

interface DigitalSigningHubWorkspaceProps {
  state: AppState;
  activeClientId?: string;
  canDelete?: boolean;
  canConfigure?: boolean;
  actorName?: string;
  actorRole?: string;
  onUpdateState: (updater: (prev: AppState) => AppState, auditAction?: string) => void;
  onPreviewFile: (target: PreviewTarget) => void;
  onNotify: (msg: string, isOk?: boolean) => void;
  onSyncFileToClientDrive?: ClientDriveSyncHandler;
}

interface CompletedStudioSignature {
  logId: string;
  protocolo: string;
  method: 'a1' | 'a3';
  companyId?: string;
  companyName: string;
  clientEmail?: string;
  clientPhone?: string;
  signedFileName: string;
  signedPdfBlob: Blob;
  signedDocId?: string;
  signedDocAid: string;
  signedDocUrl: string;
  auditDocId?: string;
  auditDocAid: string;
  auditDocUrl: string;
  auditFileName: string;
  auditPdfBlob: Blob;
  auditRecord: DigitalSignatureAuditRecord;
  contractRef: string;
  contractTitle: string;
  signerName: string;
  signedAtIso: string;
  signerIp: string;
  sentToPortal: boolean;
}

export function DigitalSigningHubWorkspace({
  state,
  activeClientId,
  canDelete = true,
  canConfigure = true,
  actorName,
  actorRole,
  onUpdateState,
  onPreviewFile,
  onNotify,
  onSyncFileToClientDrive,
}: DigitalSigningHubWorkspaceProps) {
  const { confirmDelete } = useConfirmAction();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const a3SignedImportRef = useRef<HTMLInputElement>(null);
  const effectiveActorName =
    actorName || state.config.prest.contador || state.config.prest.nome || 'Administrador';
  const activeClients = useMemo(
    () => state.c.filter((c) => c.st !== 'inativo'),
    [state.c],
  );

  // Top workspace tab: Sign documents vs Centralized Certificate & Security Management
  const [workspaceView, setWorkspaceView] = useState<'assinar' | 'certificados'>('assinar');

  // Primary mode: single document vs batch
  const [signingMode, setSigningMode] = useState<'single' | 'batch'>('single');

  // Document origin: System document vs Computer file
  const [docOrigin, setDocOrigin] = useState<'sistema' | 'computador'>('sistema');

  // Company & Document selection
  const [selectedCompanyId, setSelectedCompanyId] = useState<string>(
    activeClientId || activeClients[0]?.id || '',
  );
  const [selectedDocId, setSelectedDocId] = useState<string>('');
  const [localPdfFileName, setLocalPdfFileName] = useState('');
  const [localPdfBytes, setLocalPdfBytes] = useState<Uint8Array | null>(null);

  // Loaded PDF bytes for the live positioning canvas
  const [activePdfBytes, setActivePdfBytes] = useState<Uint8Array | null>(null);
  const [activePdfName, setActivePdfName] = useState<string>('');
  const [loadingPdf, setLoadingPdf] = useState(false);

  // Hosted A1 certificates + quick certificate selection
  const [hostedA1Certs, setHostedA1Certs] = useState<HostedA1CertificateMeta[]>([]);
  const [loadingCerts, setLoadingCerts] = useState(true);
  const hasLoadedCertsOnceRef = useRef(false);
  const [selectedCertValue, setSelectedCertValue] = useState<string>('');
  const [generatingDemoA1, setGeneratingDemoA1] = useState(false);

  // Server-side A1 validity verification cache
  const [serverA1Validity, setServerA1Validity] = useState<{
    certId: string;
    report: CertificateValidityReport;
  } | null>(null);

  // Token A3 hardware-token state (NO simulated PIN signing!)
  const savedA3 = state.config.a3Preferences;
  const [a3SignerName, setA3SignerName] = useState(
    savedA3?.defaultSignerName || state.config.prest.contador || state.config.prest.nome || '',
  );
  const [a3Probe, setA3Probe] = useState<LocalA3BridgeProbe | null>(null);
  const [probingA3, setProbingA3] = useState(false);
  const [importingA3Signed, setImportingA3Signed] = useState(false);

  // Live PDF signature placement
  const defaultStamp =
    SIGNATURE_STAMP_SIZES.find((s) => s.id === (savedA3?.defaultStampSize || 'padrao')) ||
    SIGNATURE_STAMP_SIZES[1];
  const [totalPages, setTotalPages] = useState(1);
  const [pageDims, setPageDims] = useState<PdfPageDimensionsPt>(DEFAULT_A4_PAGE_DIMS_PT);
  const [placement, setPlacement] = useState<SignaturePlacement>(
    savedA3?.savedPlacement || {
      page: 1,
      xPercent: 56,
      yPercent: 82,
      widthPercent: defaultStamp.widthPercent,
      heightPercent: defaultStamp.heightPercent,
    },
  );

  // Signing execution state
  const [signing, setSigning] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [lastSigned, setLastSigned] = useState<CompletedStudioSignature | null>(null);

  // Batch signing state
  const [batchLocalItems, setBatchLocalItems] = useState<StudioBatchQueueItem[]>([]);
  const [selectedBatchIds, setSelectedBatchIds] = useState<string[]>([]);
  const [batchPreviewItemId, setBatchPreviewItemId] = useState<string>('');
  const [batchRunning, setBatchRunning] = useState(false);
  const [batchProgress, setBatchProgress] = useState<StudioBatchProgress | null>(null);
  const [batchItemStates, setBatchItemStates] = useState<
    Record<string, StudioBatchItemExecutionState>
  >({});
  const [lastBatchResult, setLastBatchResult] = useState<StudioBatchExecutionResult | null>(null);

  // Keep A3 signer synced if updated in certificate configuration
  useEffect(() => {
    if (savedA3?.defaultSignerName) {
      setA3SignerName(savedA3.defaultSignerName);
    }
  }, [savedA3?.defaultSignerName]);

  // Sync company when sidebar active client changes
  useEffect(() => {
    if (activeClientId && activeClients.some((c) => c.id === activeClientId)) {
      setSelectedCompanyId(activeClientId);
    } else if (!selectedCompanyId && activeClients[0]) {
      setSelectedCompanyId(activeClients[0].id);
    }
  }, [activeClientId, activeClients, selectedCompanyId]);

  const selectedCompany =
    activeClients.find((c) => c.id === selectedCompanyId) || null;

  const refreshHostedA1 = async () => {
    const isFirstLoad = !hasLoadedCertsOnceRef.current;
    if (isFirstLoad) {
      setLoadingCerts(true);
    }
    try {
      const list = await listHostedA1Certificates();
      hasLoadedCertsOnceRef.current = true;
      setHostedA1Certs(list);
      setSelectedCertValue((prev) => {
        if (prev === STUDIO_TOKEN_A3_VALUE) return prev;
        if (prev && list.some((c) => `a1:${c.id}` === prev)) return prev;
        const matched = matchCompanyA1Certificate(list, {
          id: selectedCompany?.id,
          nome: selectedCompany?.nome,
          doc: selectedCompany?.doc,
        }).certificate;
        return matched ? `a1:${matched.id}` : STUDIO_TOKEN_A3_VALUE;
      });
    } finally {
      if (isFirstLoad) {
        setLoadingCerts(false);
      }
    }
  };

  useEffect(() => {
    void refreshHostedA1();
    const handleUpdated = () => {
      void refreshHostedA1();
    };
    window.addEventListener(CERTIFICATES_UPDATED_EVENT, handleUpdated);
    return () => {
      window.removeEventListener(CERTIFICATES_UPDATED_EVENT, handleUpdated);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Automatically select matching company A1 certificate when company changes
  useEffect(() => {
    if (hostedA1Certs.length === 0) return;
    if (selectedCertValue === STUDIO_TOKEN_A3_VALUE) return;
    const matched = matchCompanyA1Certificate(hostedA1Certs, {
      id: selectedCompany?.id,
      nome: selectedCompany?.nome,
      doc: selectedCompany?.doc,
    }).certificate;
    if (matched) {
      setSelectedCertValue(`a1:${matched.id}`);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedCompany?.id, hostedA1Certs.length]);

  const certificateAlertDays = clampCertificateAlertDays(state.config.certificateAlertDays);

  // Automatic certificate expiration & error alerts across all configured A1 + A3 certs
  const certAlertSummary = useMemo(
    () =>
      summarizeCertificateAlerts(
        hostedA1Certs,
        savedA3 &&
          (savedA3.defaultSignerName || savedA3.defaultTokenLabel || savedA3.defaultValidTo)
          ? {
              signerName: savedA3.defaultSignerName,
              signerDoc: savedA3.defaultSignerDoc,
              tokenLabel: savedA3.defaultTokenLabel,
              provider: savedA3.defaultProvider,
              validFromIso: savedA3.defaultValidFrom,
              validToIso: savedA3.defaultValidTo,
            }
          : null,
        new Date(),
        certificateAlertDays,
      ),
    [hostedA1Certs, savedA3, certificateAlertDays],
  );

  const companyDocuments = useMemo(
    () => (selectedCompany ? collectCompanySignableDocuments(state, selectedCompany.id) : []),
    [state, selectedCompany],
  );

  // Unified quick-scroll certificate list
  const quickCertItems = useMemo<QuickCertificateItem[]>(
    () =>
      buildQuickCertificateList(
        hostedA1Certs,
        savedA3,
        state.config.prest.contador || state.config.prest.nome,
        new Date(),
        certificateAlertDays,
      ),
    [
      hostedA1Certs,
      savedA3,
      state.config.prest.contador,
      state.config.prest.nome,
      certificateAlertDays,
    ],
  );

  const selectedQuickCert =
    quickCertItems.find((item) => item.value === selectedCertValue) ||
    quickCertItems[0] ||
    null;

  const certMode: 'a1' | 'a3' = selectedQuickCert?.kind === 'a1' ? 'a1' : 'a3';
  const selectedA1Cert = selectedQuickCert?.cert || null;

  // Verify selected hosted A1 certificate against server vault automatically
  useEffect(() => {
    if (certMode !== 'a1' || !selectedA1Cert) {
      setServerA1Validity(null);
      return;
    }
    let cancelled = false;
    const certId = selectedA1Cert.id;
    void validateHostedA1CertificateApi(certId).then((report) => {
      if (!cancelled) {
        setServerA1Validity({ certId, report });
      }
    });
    return () => {
      cancelled = true;
    };
  }, [certMode, selectedA1Cert?.id]);

  // Clear previous A3 bridge probe when switching away from A3
  useEffect(() => {
    if (certMode !== 'a3') {
      setA3Probe(null);
    }
  }, [certMode]);

  const activeCertValidity: CertificateValidityReport = useMemo(() => {
    if (certMode === 'a1') {
      const localReport = validateA1Certificate(selectedA1Cert, new Date(), certificateAlertDays);
      if (
        selectedA1Cert &&
        serverA1Validity?.certId === selectedA1Cert.id &&
        !serverA1Validity.report.canSign
      ) {
        return serverA1Validity.report;
      }
      return localReport;
    }
    return validateA3Certificate(
      {
        signerName: a3SignerName,
        signerDoc: savedA3?.defaultSignerDoc,
        tokenLabel: savedA3?.defaultTokenLabel || 'Token / Cartão A3',
        provider: savedA3?.defaultProvider || 'token_usb_pkcs11',
        validFromIso: savedA3?.defaultValidFrom,
        validToIso: savedA3?.defaultValidTo,
      },
      new Date(),
      certificateAlertDays,
    );
  }, [
    certMode,
    selectedA1Cert,
    serverA1Validity,
    a3SignerName,
    savedA3?.defaultSignerDoc,
    savedA3?.defaultTokenLabel,
    savedA3?.defaultProvider,
    savedA3?.defaultValidFrom,
    savedA3?.defaultValidTo,
    certificateAlertDays,
  ]);

  const selectedCompanyDoc: StudioSelectableDocument | null =
    docOrigin === 'sistema'
      ? companyDocuments.find((d) => d.id === selectedDocId) || null
      : null;

  // Batch queue items
  const batchAvailableItems = useMemo<StudioBatchQueueItem[]>(() => {
    const companyQueue = companyDocuments
      .filter(
        (doc) =>
          !(
            doc.kind === 'client_pdf' &&
            (Boolean(doc.documentItem?.assinaturaDigital) ||
              /-Assinado-(A1|A3)\.pdf$/i.test(doc.fileName))
          ),
      )
      .map(companyDocToBatchQueueItem);
    return [...companyQueue, ...batchLocalItems];
  }, [companyDocuments, batchLocalItems]);

  const selectedBatchQueueItems = useMemo(() => {
    const set = new Set(selectedBatchIds);
    return batchAvailableItems.filter((item) => set.has(item.id));
  }, [batchAvailableItems, selectedBatchIds]);

  const batchPreviewItem = useMemo(() => {
    if (batchPreviewItemId) {
      const exact = batchAvailableItems.find((i) => i.id === batchPreviewItemId);
      if (exact) return exact;
    }
    return selectedBatchQueueItems[0] || batchAvailableItems[0] || null;
  }, [batchAvailableItems, batchPreviewItemId, selectedBatchQueueItems]);

  const resolveCompanyDocBytes = async (doc: StudioSelectableDocument): Promise<Uint8Array> => {
    if (doc.kind === 'generated_contract' && doc.generatedContract) {
      const rec = doc.generatedContract;
      const acc = resolveDocumentAccountant(state, rec.accountantId);
      const built = buildContractDocument(rec.formData, acc, state.config.prest, rec.numero);
      const { blob } = await generateContractPdf(built, acc, state.config.prest);
      return blobToUint8Array(blob);
    }
    if (doc.kind === 'monthly_contract' && doc.monthlyContract) {
      const m = doc.monthlyContract;
      const cli = state.c.find((c) => c.id === m.cli);
      const acc = resolveDocumentAccountant(state);
      const formData = createDefaultContractFormData(
        'prestacao_servicos_contabeis',
        cli,
        acc,
        state.config.prest,
      );
      formData.honorariosMensais = m.valor;
      formData.diaVencimentoHonorarios = m.dia;
      if (m.desc) formData.observacoesAdicionais = m.desc;
      const built = buildContractDocument(formData, acc, state.config.prest, doc.contractRef);
      const { blob } = await generateContractPdf(built, acc, state.config.prest);
      return blobToUint8Array(blob);
    }
    if (doc.kind === 'client_pdf' && doc.documentItem) {
      const blob = await getUploadedBlob(doc.documentItem.aid, doc.documentItem.url);
      if (!blob) {
        throw new Error('Arquivo PDF original indisponível no armazenamento local.');
      }
      return blobToUint8Array(blob);
    }
    throw new Error('Documento selecionado não suportado.');
  };

  // Auto-select first document when switching company
  useEffect(() => {
    setErrorMsg('');
    setBatchItemStates({});
    setBatchProgress(null);
    setLastBatchResult(null);
    if (!selectedCompany) {
      setSelectedDocId('');
      setSelectedBatchIds([]);
      return;
    }
    const docs = collectCompanySignableDocuments(state, selectedCompany.id);
    setSelectedDocId((prev) => {
      if (prev && docs.some((d) => d.id === prev)) return prev;
      return docs[0]?.id || '';
    });
    const pendingIds = docs.filter((d) => !d.alreadySigned).map((d) => d.id);
    setSelectedBatchIds(pendingIds.length > 0 ? pendingIds : docs.map((d) => d.id));
  }, [selectedCompanyId, state.generatedContracts, state.m, state.d]);

  // Load PDF bytes whenever active document changes
  useEffect(() => {
    let cancelled = false;

    const loadActivePdf = async () => {
      setErrorMsg('');
      if (signingMode === 'batch') {
        if (!batchPreviewItem) {
          setActivePdfBytes(null);
          setActivePdfName('');
          return;
        }
        if (batchPreviewItem.kind === 'local_pdf') {
          setActivePdfBytes(batchPreviewItem.localBytes || null);
          setActivePdfName(batchPreviewItem.fileName);
          return;
        }
        if (batchPreviewItem.companyDoc) {
          setLoadingPdf(true);
          try {
            const bytes = await resolveCompanyDocBytes(batchPreviewItem.companyDoc);
            if (!cancelled) {
              setActivePdfBytes(bytes);
              setActivePdfName(batchPreviewItem.fileName);
            }
          } catch (err) {
            if (!cancelled) {
              setActivePdfBytes(null);
              setActivePdfName('');
              setErrorMsg(
                err instanceof Error ? err.message : 'Não foi possível carregar o PDF.',
              );
            }
          } finally {
            if (!cancelled) setLoadingPdf(false);
          }
        }
        return;
      }

      if (docOrigin === 'computador') {
        setActivePdfBytes(localPdfBytes);
        setActivePdfName(localPdfFileName);
        return;
      }

      if (!selectedCompanyDoc) {
        setActivePdfBytes(null);
        setActivePdfName('');
        return;
      }

      setLoadingPdf(true);
      try {
        const bytes = await resolveCompanyDocBytes(selectedCompanyDoc);
        if (!cancelled) {
          setActivePdfBytes(bytes);
          setActivePdfName(selectedCompanyDoc.fileName);
        }
      } catch (err) {
        if (!cancelled) {
          setActivePdfBytes(null);
          setActivePdfName('');
          setErrorMsg(
            err instanceof Error ? err.message : 'Não foi possível carregar o documento PDF.',
          );
        }
      } finally {
        if (!cancelled) setLoadingPdf(false);
      }
    };

    void loadActivePdf();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    signingMode,
    docOrigin,
    selectedDocId,
    selectedCompanyId,
    localPdfBytes,
    localPdfFileName,
    batchPreviewItem?.id,
  ]);

  const handleSelectLocalPdf = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!file.name.toLowerCase().endsWith('.pdf') && file.type !== 'application/pdf') {
      onNotify('Selecione um arquivo em formato PDF (.pdf).');
      return;
    }
    const buf = await file.arrayBuffer();
    setLocalPdfBytes(new Uint8Array(buf));
    setLocalPdfFileName(file.name);
    setDocOrigin('computador');
    setLastSigned(null);
    setErrorMsg('');
    onNotify(
      `Arquivo "${file.name}" carregado! Posicione a assinatura no PDF e clique em Assinar.`,
      true,
    );
  };

  const handleQuickDemoA1 = async () => {
    if (!canConfigure) {
      onNotify('Apenas usuários autorizados podem cadastrar certificados digitais.', false);
      return;
    }
    setGeneratingDemoA1(true);
    try {
      const cert = await createDemoHostedA1Certificate({
        holderName:
          state.config.prest.contador || state.config.prest.nome || 'CONTADOR RESPONSAVEL',
        documentDigits: (state.config.prest.cpf || '').replace(/\D/g, ''),
        label: `${state.config.prest.contador || 'Escritório'} — A1`,
        companyId: selectedCompany?.id,
        companyName: selectedCompany?.nome,
        actorName: effectiveActorName,
        actorRole,
      });
      await refreshHostedA1();
      setSelectedCertValue(`a1:${cert.id}`);
      onNotify(`Certificado A1 "${cert.label}" configurado e salvo com criptografia!`, true);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Falha ao carregar A1 de teste.');
    } finally {
      setGeneratingDemoA1(false);
    }
  };

  const singleReadiness = evaluateQuickSignReadiness({
    hasPdfBytes: Boolean(activePdfBytes && activePdfBytes.length > 32),
    certificateMode: certMode,
    hasSelectedA1: Boolean(selectedA1Cert),
    certificateValidity: activeCertValidity,
    placement,
    a3SignerName,
    a3Provider: 'gov_br_externo',
    a3Pin: '',
  });

  const batchReadiness = evaluateStudioBatchReadiness({
    companyId: selectedCompanyId,
    selectedCount: selectedBatchQueueItems.length,
    certificateMode: certMode,
    hasSelectedA1: Boolean(selectedA1Cert),
    certificateValidity: activeCertValidity,
    placement,
    savedPlacement: placement,
    a3SignerName,
    a3Provider: 'gov_br_externo',
    a3Pin: '',
  });

  const validA1Cert = useMemo(
    () => hostedA1Certs.find((c) => validateA1Certificate(c).canSign) || null,
    [hostedA1Certs],
  );

  const signerPreviewName =
    certMode === 'a1'
      ? selectedA1Cert?.subjectCn || state.config.prest.contador || 'Certificado A1'
      : a3SignerName || state.config.prest.contador || 'Titular Token A3';

  const signerPreviewDoc =
    certMode === 'a1' ? selectedA1Cert?.documentNumber : savedA3?.defaultSignerDoc;

  const exactCoordsSummary = formatSavedPlacementSummary(
    computeExactPdfCoordinates(placement, pageDims, totalPages),
  );

  // Legally compliant A3 Step 1: Export PDF to sign on physical Token / Smartcard / Assinador Serpro / Gov.br
  const handleExportPdfForA3 = async () => {
    if (!activePdfBytes || !activePdfName) {
      setErrorMsg('Selecione um documento PDF antes de exportar para o Token A3.');
      return;
    }
    if (!activeCertValidity.canSign) {
      setErrorMsg(activeCertValidity.message);
      onNotify(activeCertValidity.message, false);
      return;
    }
    const fileName = activePdfName.toLowerCase().endsWith('.pdf')
      ? activePdfName
      : `${activePdfName}.pdf`;
    await triggerDownload(
      fileName,
      new Blob([activePdfBytes.buffer as ArrayBuffer], { type: 'application/pdf' }),
    );
    await recordA3CertificateAuditLog({
      action: 'preparo_a3',
      certLabel: savedA3?.defaultTokenLabel || 'Token / Cartão A3',
      companyId: selectedCompany?.id,
      companyName: selectedCompany?.nome,
      documentName: fileName,
      detail: `PDF exportado para assinatura física com Token / Cartão A3 (${a3SignerName.trim() || savedA3?.defaultSignerName || effectiveActorName}).`,
      actorName: effectiveActorName,
      actorRole,
    });
    onUpdateState(
      (prev) => prev,
      `Exportou "${fileName}" para assinatura física via Certificado A3 (${selectedCompany?.nome || 'Avulso'})`,
    );
    onNotify(
      `PDF "${fileName}" exportado! Assine no Assinador Serpro, Gov.br ou driver do seu Token A3 e depois importe o arquivo assinado abaixo.`,
      true,
    );
  };

  // Legally compliant A3 Step 2: Import the real externally A3-signed PDF with full audit trail
  const handleImportExternallySignedA3Pdf = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!file.name.toLowerCase().endsWith('.pdf') && file.type !== 'application/pdf') {
      onNotify('Selecione o arquivo PDF assinado pelo Token A3 (.pdf).', false);
      return;
    }
    if (!activeCertValidity.canSign) {
      setErrorMsg(activeCertValidity.message);
      onNotify(activeCertValidity.message, false);
      return;
    }

    setImportingA3Signed(true);
    setErrorMsg('');
    try {
      const signedBytes = new Uint8Array(await file.arrayBuffer());
      const net = await fetchSignerNetworkMeta();
      const signedAtIso = net.serverTimestampIso;
      const signerIp = net.ip;
      const protocolo = generateSignatureProtocol(
        (state.signedDocuments || []).length,
        signedAtIso,
      );
      const baseFileName = activePdfName || file.name;
      const signedFileName = file.name.toLowerCase().endsWith('.pdf')
        ? file.name
        : buildStudioSignedFilename(baseFileName, 'a3');
      const companyName = selectedCompany?.nome || 'Documento Avulso';
      const contractRef =
        selectedCompanyDoc?.contractRef || baseFileName.replace(/\.pdf$/i, '');
      const contractTitle = selectedCompanyDoc?.contractTitle || baseFileName;
      const finalSignerName =
        a3SignerName.trim() || savedA3?.defaultSignerName || effectiveActorName;
      const finalSignerDoc = savedA3?.defaultSignerDoc;
      const certIssuer =
        savedA3?.defaultIssuerCn || savedA3?.defaultTokenLabel || 'ICP-Brasil · Token / Cartão A3';
      const pdfSha256Hex =
        (await computeBytesSha256Hex(signedBytes)) ||
        protocolo.replace(/[^A-Z0-9]/g, '');

      const signedPdfBlob = new Blob([signedBytes.buffer as ArrayBuffer], {
        type: 'application/pdf',
      });
      const signedAid = uid();
      const signedStored = await storeUploadedBlob(signedAid, signedPdfBlob);
      const signedDocId = selectedCompany ? uid() : undefined;
      const auditDocId = selectedCompany ? uid() : undefined;

      const auditRecord: DigitalSignatureAuditRecord = {
        protocolo,
        status: 'assinado',
        metodo: 'a3',
        token: generateSignatureToken(),
        solicitadoEmIso: signedAtIso,
        solicitadoPor: effectiveActorName,
        signatarioNome: finalSignerName,
        signatarioDoc: finalSignerDoc,
        signatarioEmail: selectedCompany?.email,
        signatarioTel: selectedCompany?.tel,
        assinadoEmIso: signedAtIso,
        signatarioIp: signerIp,
        userAgent: typeof navigator !== 'undefined' ? navigator.userAgent : 'Web Client',
        hashSha256: pdfSha256Hex,
        certificadoCn: finalSignerName,
        certificadoEmissor: certIssuer,
        certificadoValidadeAte: savedA3?.defaultValidTo,
        signedDocId,
        signedDocName: signedFileName,
        auditDocId,
        consentimentoAceito: true,
      };

      const { blob: auditBlob, filename: auditFileName } =
        await generateDigitalSignatureAuditPdf({
          provider: state.config.prest,
          contractRef,
          contractTitle,
          clientName: companyName,
          clientDoc: selectedCompany?.doc,
          record: auditRecord,
        });
      auditRecord.auditDocName = auditFileName;

      const auditAid = uid();
      const auditStored = await storeUploadedBlob(auditAid, auditBlob);

      const auditDocItem =
        selectedCompany && auditDocId
          ? buildSignatureAuditDocumentItem({
              docId: auditDocId,
              clientId: selectedCompany.id,
              contractRef,
              contractTitle,
              record: auditRecord,
              aid: auditAid,
              url: auditStored.url,
              sizeBytes: auditBlob.size,
            })
          : null;

      const signedDocItem: DocumentItem | null =
        selectedCompany && signedDocId
          ? {
              id: signedDocId,
              cli: selectedCompany.id,
              nome: signedFileName,
              aid: signedAid,
              url: signedStored.url,
              tam: signedPdfBlob.size,
              tipo: 'doc',
              cat: 'doc',
              tp: 'ct',
              dir: 'r',
              ref: contractRef,
              desc: `Assinado via Token / Dispositivo A3 (importado) · Protocolo ${protocolo}`,
              vis: false,
              data: todayIso(),
              assinaturaDigital: auditRecord,
            }
          : null;

      const logId = uid();
      const logItem: SignedDocumentLogItem = {
        id: logId,
        protocolo,
        clientId: selectedCompany?.id,
        clientName: companyName,
        sourceDocId: selectedCompanyDoc?.recordId,
        sourceDocName: baseFileName,
        signedDocId,
        signedDocName: signedFileName,
        auditDocId,
        auditDocName: auditFileName,
        metodo: 'a3',
        signatarioNome: finalSignerName,
        signatarioDoc: finalSignerDoc,
        certificadoCn: finalSignerName,
        certificadoEmissor: certIssuer,
        assinadoEmIso: signedAtIso,
        signatarioIp: signerIp,
        hashSha256: pdfSha256Hex,
      };

      onUpdateState((prev) => {
        const nextDocs = [...prev.d];
        if (auditDocItem) nextDocs.unshift(auditDocItem);
        if (signedDocItem) nextDocs.unshift(signedDocItem);
        return {
          ...prev,
          d: nextDocs,
          generatedContracts:
            selectedCompanyDoc?.kind === 'generated_contract'
              ? prev.generatedContracts.map((gc) =>
                  gc.id === selectedCompanyDoc.recordId
                    ? { ...gc, status: 'assinado' as const, assinaturaDigital: auditRecord }
                    : gc,
                )
              : prev.generatedContracts,
          m:
            selectedCompanyDoc?.kind === 'monthly_contract'
              ? prev.m.map((mc) =>
                  mc.id === selectedCompanyDoc.recordId
                    ? { ...mc, assinaturaDigital: auditRecord }
                    : mc,
                )
              : prev.m,
          signedDocuments: [logItem, ...(prev.signedDocuments || [])],
        };
      }, `Importou PDF assinado com Token A3 "${signedFileName}" (${protocolo})`);

      await recordA3CertificateAuditLog({
        action: 'importacao_a3',
        certLabel: savedA3?.defaultTokenLabel || 'Token / Cartão A3',
        companyId: selectedCompany?.id,
        companyName,
        documentName: signedFileName,
        protocol: protocolo,
        detail: `PDF assinado externamente no dispositivo A3 (${finalSignerName}) anexado com SHA-256 ${pdfSha256Hex.slice(0, 16)}…`,
        actorName: effectiveActorName,
        actorRole,
      });

      if (selectedCompany && onSyncFileToClientDrive) {
        void onSyncFileToClientDrive({
          clientId: selectedCompany.id,
          filename: signedFileName,
          blob: signedPdfBlob,
        });
      }

      setLastSigned({
        logId,
        protocolo,
        method: 'a3',
        companyId: selectedCompany?.id,
        companyName,
        clientEmail: selectedCompany?.email,
        clientPhone: selectedCompany?.tel,
        signedFileName,
        signedPdfBlob,
        signedDocId,
        signedDocAid: signedAid,
        signedDocUrl: signedStored.url,
        auditDocId,
        auditDocAid: auditAid,
        auditDocUrl: auditStored.url,
        auditFileName,
        auditPdfBlob: auditBlob,
        auditRecord,
        contractRef,
        contractTitle,
        signerName: finalSignerName,
        signedAtIso,
        signerIp,
        sentToPortal: false,
      });

      onNotify(
        `PDF assinado com Token A3 "${signedFileName}" registrado com sucesso (Protocolo ${protocolo})!`,
        true,
      );
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Não foi possível importar o PDF assinado pelo Token A3.';
      setErrorMsg(msg);
      onNotify(msg, false);
    } finally {
      setImportingA3Signed(false);
    }
  };

  // Single Document Signing Handler (A1 cryptographic automatic signing only — A3 never simulated!)
  const handleSignDocument = async (e: FormEvent) => {
    e.preventDefault();
    if (certMode === 'a3') {
      setErrorMsg(
        'O certificado A3 exige autenticação no token ou cartão físico. Use os botões "Exportar PDF para Assinar no Token A3" e "Importar PDF Assinado pelo Token A3".',
      );
      return;
    }
    if (!singleReadiness.ready || !activePdfBytes || !selectedA1Cert) {
      setErrorMsg(singleReadiness.reason || 'Verifique o documento e o certificado A1 selecionado.');
      return;
    }

    setSigning(true);
    setErrorMsg('');

    try {
      // Fresh server-side check for A1 before signing
      const freshReport = await validateHostedA1CertificateApi(selectedA1Cert.id);
      setServerA1Validity({ certId: selectedA1Cert.id, report: freshReport });
      if (!freshReport.canSign) {
        setErrorMsg(freshReport.message);
        onNotify(freshReport.message);
        return;
      }

      const resolvedPlacement = clampSignaturePlacement(placement, totalPages);
      const protocolo = generateSignatureProtocol(
        (state.signedDocuments || []).length,
        new Date().toISOString(),
      );
      const baseFileName = activePdfName || 'Documento.pdf';
      const signedFileName = buildStudioSignedFilename(baseFileName, 'a1');
      const companyName = selectedCompany?.nome || 'Documento Avulso';
      const contractRef =
        selectedCompanyDoc?.contractRef || baseFileName.replace(/\.pdf$/i, '');
      const contractTitle = selectedCompanyDoc?.contractTitle || baseFileName;

      const apiRes = await signPdfWithHostedA1Api({
        certId: selectedA1Cert.id,
        pdfBytes: activePdfBytes,
        protocol: protocolo,
        placement: resolvedPlacement,
        reason: `Assinatura digital — ${contractTitle}`,
        location: state.config.prest.cidade || 'Brasil',
        actorName: effectiveActorName,
        actorRole,
        companyId: selectedCompany?.id,
        companyName,
        documentName: baseFileName,
      });

      const signedPdfBlob = apiRes.signedPdfBlob;
      const signedAtIso = apiRes.signedAtIso;
      const signerIp = apiRes.signerIp;
      const pdfSha256Hex = apiRes.pdfSha256Hex;
      const cmsSignatureBase64 = apiRes.cmsSignatureBase64;
      const finalSignerName = apiRes.certificate.subjectCn;
      const finalSignerDoc = apiRes.certificate.documentNumber;
      const certCn = apiRes.certificate.subjectCn;
      const certIssuer = apiRes.certificate.issuerCn;
      const certSerial = apiRes.certificate.serialNumber;
      const certValidTo = apiRes.certificate.validToIso;

      const signedAid = uid();
      const signedStored = await storeUploadedBlob(signedAid, signedPdfBlob);
      const signedDocId = selectedCompany ? uid() : undefined;
      const auditDocId = selectedCompany ? uid() : undefined;

      const auditRecord: DigitalSignatureAuditRecord = {
        protocolo,
        status: 'assinado',
        metodo: certMode,
        token: generateSignatureToken(),
        solicitadoEmIso: signedAtIso,
        solicitadoPor: state.config.prest.contador || state.config.prest.nome || 'Escritório',
        signatarioNome: finalSignerName,
        signatarioDoc: finalSignerDoc,
        signatarioEmail: selectedCompany?.email,
        signatarioTel: selectedCompany?.tel,
        assinadoEmIso: signedAtIso,
        signatarioIp: signerIp,
        userAgent: typeof navigator !== 'undefined' ? navigator.userAgent : 'Web Client',
        hashSha256: pdfSha256Hex,
        certificadoId: selectedA1Cert?.id,
        certificadoCn: certCn,
        certificadoEmissor: certIssuer,
        certificadoSerial: certSerial,
        certificadoValidadeAte: certValidTo,
        cmsSignatureBase64,
        placement: resolvedPlacement,
        signedDocId,
        signedDocName: signedFileName,
        auditDocId,
        consentimentoAceito: true,
      };

      // Generate Audit Certificate PDF
      const { blob: auditBlob, filename: auditFileName } =
        await generateDigitalSignatureAuditPdf({
          provider: state.config.prest,
          contractRef,
          contractTitle,
          clientName: companyName,
          clientDoc: selectedCompany?.doc,
          record: auditRecord,
        });
      auditRecord.auditDocName = auditFileName;

      const auditAid = uid();
      const auditStored = await storeUploadedBlob(auditAid, auditBlob);

      const auditDocItem =
        selectedCompany && auditDocId
          ? buildSignatureAuditDocumentItem({
              docId: auditDocId,
              clientId: selectedCompany.id,
              contractRef,
              contractTitle,
              record: auditRecord,
              aid: auditAid,
              url: auditStored.url,
              sizeBytes: auditBlob.size,
            })
          : null;

      const signedDocItem: DocumentItem | null =
        selectedCompany && signedDocId
          ? {
              id: signedDocId,
              cli: selectedCompany.id,
              nome: signedFileName,
              aid: signedAid,
              url: signedStored.url,
              tam: signedPdfBlob.size,
              tipo: 'doc',
              cat: 'doc',
              tp: 'ct',
              dir: 'r',
              ref: contractRef,
              desc: `Assinado digitalmente (${certMode.toUpperCase()}) · Protocolo ${protocolo}`,
              // Starts archived privately; user can 1-click "Enviar ao Portal do Cliente"
              vis: false,
              data: todayIso(),
              assinaturaDigital: auditRecord,
            }
          : null;

      const logId = uid();
      const logItem: SignedDocumentLogItem = {
        id: logId,
        protocolo,
        clientId: selectedCompany?.id,
        clientName: companyName,
        sourceDocId: selectedCompanyDoc?.recordId,
        sourceDocName: baseFileName,
        signedDocId,
        signedDocName: signedFileName,
        auditDocId,
        auditDocName: auditFileName,
        metodo: certMode,
        signatarioNome: finalSignerName,
        signatarioDoc: finalSignerDoc,
        certificadoCn: certCn,
        certificadoEmissor: certIssuer,
        certificadoSerial: certSerial,
        assinadoEmIso: signedAtIso,
        signatarioIp: signerIp,
        hashSha256: pdfSha256Hex,
        cmsSignatureBase64,
        placement: resolvedPlacement,
      };

      onUpdateState((prev) => {
        const withSavedCoords = persistA3PlacementInState(prev, resolvedPlacement, signedAtIso);
        const nextDocs = [...withSavedCoords.d];
        if (auditDocItem) nextDocs.unshift(auditDocItem);
        if (signedDocItem) nextDocs.unshift(signedDocItem);

        return {
          ...withSavedCoords,
          d: nextDocs,
          generatedContracts:
            selectedCompanyDoc?.kind === 'generated_contract'
              ? withSavedCoords.generatedContracts.map((gc) =>
                  gc.id === selectedCompanyDoc.recordId
                    ? { ...gc, status: 'assinado' as const, assinaturaDigital: auditRecord }
                    : gc,
                )
              : withSavedCoords.generatedContracts,
          m:
            selectedCompanyDoc?.kind === 'monthly_contract'
              ? withSavedCoords.m.map((mc) =>
                  mc.id === selectedCompanyDoc.recordId
                    ? { ...mc, assinaturaDigital: auditRecord }
                    : mc,
                )
              : withSavedCoords.m,
          signedDocuments: [logItem, ...(withSavedCoords.signedDocuments || [])],
        };
      }, `Assinou digitalmente "${baseFileName}" (${certMode.toUpperCase()} · ${protocolo})`);

      if (selectedCompany && onSyncFileToClientDrive) {
        void onSyncFileToClientDrive({
          clientId: selectedCompany.id,
          filename: signedFileName,
          blob: signedPdfBlob,
        });
      }

      setLastSigned({
        logId,
        protocolo,
        method: 'a1',
        companyId: selectedCompany?.id,
        companyName,
        clientEmail: selectedCompany?.email,
        clientPhone: selectedCompany?.tel,
        signedFileName,
        signedPdfBlob,
        signedDocId,
        signedDocAid: signedAid,
        signedDocUrl: signedStored.url,
        auditDocId,
        auditDocAid: auditAid,
        auditDocUrl: auditStored.url,
        auditFileName,
        auditPdfBlob: auditBlob,
        auditRecord,
        contractRef,
        contractTitle,
        signerName: finalSignerName,
        signedAtIso,
        signerIp,
        sentToPortal: false,
      });

      void refreshHostedA1();
      onNotify(
        `Documento "${signedFileName}" assinado automaticamente com A1! Você pode abrir, salvar ou enviar.`,
        true,
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Não foi possível assinar o documento.';
      setErrorMsg(msg);
      onNotify(msg);
    } finally {
      setSigning(false);
    }
  };

  // Publish signed document directly to the Client Portal (documents + chat notice)
  const handleSendToClientPortal = (target: {
    companyId?: string;
    signedDocId?: string;
    signedFileName: string;
    protocolo: string;
  }) => {
    if (!target.companyId) {
      onNotify('Vincule uma empresa para enviar o documento ao Portal do Cliente.');
      return;
    }
    const client = state.c.find((c) => c.id === target.companyId);
    const now = Date.now();
    onUpdateState((prev) => {
      const nextDocs = target.signedDocId
        ? prev.d.map((doc) =>
            doc.id === target.signedDocId ? { ...doc, vis: true } : doc,
          )
        : prev.d;

      const chatMessage = {
        id: uid(),
        cli: target.companyId as string,
        senderRole: 'contador' as const,
        senderName: prev.config.prest.contador || prev.config.prest.nome || 'Escritório',
        topic: 'documento' as const,
        refLabel: target.protocolo,
        text: `Documento assinado digitalmente disponível no Portal: ${target.signedFileName} (Protocolo ${target.protocolo}).`,
        createdAt: now,
      };

      return {
        ...prev,
        d: nextDocs,
        clientMessages: [...(prev.clientMessages || []), chatMessage],
      };
    }, `Enviou "${target.signedFileName}" assinado para o Portal de ${client?.nome || 'cliente'}`);

    if (lastSigned && lastSigned.protocolo === target.protocolo) {
      setLastSigned((prev) => (prev ? { ...prev, sentToPortal: true } : prev));
    }
    onNotify(
      `Documento enviado ao Portal de ${client?.nome || 'cliente'} e notificação registrada!`,
      true,
    );
  };

  const handleCopySummary = async (text: string) => {
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
        onNotify('Resumo do documento assinado copiado!', true);
      } else {
        onNotify('Não foi possível acessar a área de transferência.');
      }
    } catch {
      onNotify('Não foi possível copiar o resumo.');
    }
  };

  const handleSaveSignedPdfFile = async (fileName: string, blob: Blob) => {
    await triggerDownload(fileName, blob);
    onNotify(`Arquivo "${fileName}" salvo no computador!`, true);
  };

  const handleSaveLastSignedToCompany = (companyId: string) => {
    if (!lastSigned) return;
    const company = activeClients.find((c) => c.id === companyId);
    if (!company) return;

    const newSignedDocId = uid();
    const newAuditDocId = uid();

    onUpdateState(
      (prev) =>
        saveSignedDocumentToCompanyState(prev, {
          companyId: company.id,
          protocolo: lastSigned.protocolo,
          signedDocId: newSignedDocId,
          signedAid: lastSigned.signedDocAid,
          signedUrl: lastSigned.signedDocUrl,
          signedFileName: lastSigned.signedFileName,
          signedSizeBytes: lastSigned.signedPdfBlob.size,
          auditDocId: newAuditDocId,
          auditAid: lastSigned.auditDocAid,
          auditUrl: lastSigned.auditDocUrl,
          auditSizeBytes: lastSigned.auditPdfBlob.size,
          auditRecord: lastSigned.auditRecord,
          contractRef: lastSigned.contractRef,
          contractTitle: lastSigned.contractTitle,
          todayIso: todayIso(),
        }),
      `Salvou "${lastSigned.signedFileName}" assinado no dossiê de ${company.nome}`,
    );

    if (onSyncFileToClientDrive) {
      void onSyncFileToClientDrive({
        clientId: company.id,
        filename: lastSigned.signedFileName,
        blob: lastSigned.signedPdfBlob,
      });
    }

    setLastSigned((prev) =>
      prev
        ? {
            ...prev,
            companyId: company.id,
            companyName: company.nome,
            clientEmail: company.email,
            clientPhone: company.tel,
            signedDocId: newSignedDocId,
            auditDocId: newAuditDocId,
          }
        : prev,
    );
    onNotify(`Documento salvo no dossiê de "${company.nome}"!`, true);
  };

  const handleDeleteSignedDocument = async (target: {
    protocolo: string;
    logId?: string;
    signedDocId?: string;
    auditDocId?: string;
    signedDocAid?: string;
    auditDocAid?: string;
    fileName: string;
  }) => {
    const confirmed = await confirmDelete({
      entityLabel: 'o documento assinado',
      itemName: target.fileName,
      extraDetail: `Protocolo ${target.protocolo} e arquivos vinculados serão removidos do histórico.`,
    });
    if (!confirmed) return;

    const aidsToPurge = new Set<string>();
    if (target.signedDocAid) aidsToPurge.add(target.signedDocAid);
    if (target.auditDocAid) aidsToPurge.add(target.auditDocAid);

    onUpdateState((prev) => {
      const res = removeSignedDocumentFromState(prev, {
        protocolo: target.protocolo,
        logId: target.logId,
        signedDocId: target.signedDocId,
        auditDocId: target.auditDocId,
        signedDocAid: target.signedDocAid,
        auditDocAid: target.auditDocAid,
      });
      res.removedAids.forEach((aid) => aidsToPurge.add(aid));
      return res.nextState;
    }, `Excluiu documento assinado "${target.fileName}" (${target.protocolo})`);

    aidsToPurge.forEach((aid) => {
      void deleteStoredBlob(aid);
    });

    if (lastSigned && lastSigned.protocolo === target.protocolo) {
      setLastSigned(null);
    }
    onNotify(`Documento assinado "${target.fileName}" excluído.`, true);
  };

  // Batch handlers
  const handleAddBatchLocalFiles = async (files: FileList) => {
    const added: StudioBatchQueueItem[] = [];
    for (let i = 0; i < files.length; i++) {
      const f = files[i];
      if (!f.name.toLowerCase().endsWith('.pdf') && f.type !== 'application/pdf') continue;
      const bytes = new Uint8Array(await f.arrayBuffer());
      const itemUid = uid();
      added.push({
        id: `local:${itemUid}`,
        kind: 'local_pdf',
        recordId: itemUid,
        label: f.name,
        fileName: f.name,
        contractRef: f.name.replace(/\.pdf$/i, ''),
        contractTitle: f.name,
        fileSizeBytes: bytes.length,
        localBytes: bytes,
      });
    }
    if (added.length === 0) {
      onNotify('Selecione arquivos em formato PDF (.pdf).');
      return;
    }
    setBatchLocalItems((prev) => [...prev, ...added]);
    setSelectedBatchIds((prev) => [...prev, ...added.map((a) => a.id)]);
    setBatchPreviewItemId(added[0].id);
    onNotify(`${added.length} arquivo(s) adicionado(s) ao lote.`, true);
  };

  const handleRunBatchSigning = async () => {
    if (certMode === 'a3') {
      setErrorMsg(
        'Assinatura automática em lote requer um Certificado A1 válido. O Token A3 exige autorização física individual a cada documento.',
      );
      return;
    }
    if (!selectedCompany || !batchReadiness.ready || !selectedA1Cert) {
      setErrorMsg(batchReadiness.reason || 'Verifique os arquivos e o certificado A1 do lote.');
      return;
    }
    setBatchRunning(true);
    setErrorMsg('');
    setLastBatchResult(null);
    setBatchItemStates({});

    try {
      const resolvedPlacement = clampSignaturePlacement(placement, totalPages);
      const requestedBy = effectiveActorName;

      const result = await executeStudioBatchSigning(selectedBatchQueueItems, {
        companyId: selectedCompany.id,
        companyName: selectedCompany.nome,
        companyDoc: selectedCompany.doc,
        certMode: 'a1',
        sharedPlacement: resolvedPlacement,
        existingProtocolCount: (state.signedDocuments || []).length,
        requestedBy,
        preferredDocTypeId: 'ct',
        todayIso: todayIso(),
        resolveItemBytes: async (item) => {
          if (item.kind === 'local_pdf' && item.localBytes) return item.localBytes;
          if (item.companyDoc) return resolveCompanyDocBytes(item.companyDoc);
          throw new Error('Arquivo PDF indisponível.');
        },
        signItemBytes: async ({ item, pdfBytes, protocolo, token, placement: itemPlacement }) => {
          const apiRes = await signPdfWithHostedA1Api({
            certId: selectedA1Cert.id,
            pdfBytes,
            protocol: protocolo,
            placement: itemPlacement,
            reason: `Assinatura digital em lote — ${item.contractTitle}`,
            location: state.config.prest.cidade || 'Brasil',
            actorName: effectiveActorName,
            actorRole,
            companyId: selectedCompany.id,
            companyName: selectedCompany.nome,
            documentName: item.fileName,
          });
          const auditRecord: DigitalSignatureAuditRecord = {
            protocolo,
            status: 'assinado',
            metodo: 'a1',
            token,
            solicitadoEmIso: apiRes.signedAtIso,
            solicitadoPor: requestedBy,
            signatarioNome: apiRes.certificate.subjectCn,
            signatarioDoc: apiRes.certificate.documentNumber,
            assinadoEmIso: apiRes.signedAtIso,
            signatarioIp: apiRes.signerIp,
            hashSha256: apiRes.pdfSha256Hex,
            certificadoId: apiRes.certificate.id,
            certificadoCn: apiRes.certificate.subjectCn,
            certificadoEmissor: apiRes.certificate.issuerCn,
            certificadoSerial: apiRes.certificate.serialNumber,
            certificadoValidadeAte: apiRes.certificate.validToIso,
            cmsSignatureBase64: apiRes.cmsSignatureBase64,
            placement: apiRes.placement,
            consentimentoAceito: true,
          };
          return {
            signedPdfBlob: apiRes.signedPdfBlob,
            signerName: apiRes.certificate.subjectCn,
            issuerLabel: apiRes.certificate.issuerCn,
            auditRecord,
            finalPlacement: apiRes.placement,
            cmsSignatureBase64: apiRes.cmsSignatureBase64,
          };
        },
        generateAuditPdf: (params) =>
          generateDigitalSignatureAuditPdf({
            provider: state.config.prest,
            ...params,
          }),
        storeBlob: (aid, blob) => storeUploadedBlob(aid, blob),
        createId: uid,
        onProgress: (prog) => setBatchProgress(prog),
        onItemStateChange: (itemState) =>
          setBatchItemStates((prev) => ({ ...prev, [itemState.itemId]: itemState })),
      });

      if (result.succeeded.length > 0) {
        onUpdateState(
          (prev) => applyStudioBatchSuccessToState(prev, result.succeeded),
          `Assinou ${result.succeeded.length} documento(s) em lote para ${selectedCompany.nome}`,
        );
      }
      setLastBatchResult(result);
      void refreshHostedA1();
      onNotify(
        `Lote concluído: ${result.succeeded.length} assinado(s)${
          result.failed.length ? `, ${result.failed.length} com erro` : ''
        }.`,
        result.failed.length === 0,
      );
    } finally {
      setBatchRunning(false);
    }
  };

  const handleDownloadBatchZip = async () => {
    if (!lastBatchResult) return;
    const entries: Array<{ name: string; bytes: Uint8Array }> = [];
    for (const entry of lastBatchResult.succeeded) {
      entries.push({
        name: entry.signedFileName,
        bytes: await blobToUint8Array(entry.signedPdfBlob),
      });
    }
    if (entries.length === 0) return;
    const zipBytes = buildSimpleZipBytes(entries);
    await triggerDownload(
      `Assinatura-Lote-${todayIso()}.zip`,
      new Blob([zipBytes.buffer as ArrayBuffer], { type: 'application/zip' }),
    );
  };

  const recentSigned = useMemo(() => {
    const all = state.signedDocuments || [];
    if (!selectedCompanyId) return all.slice(0, 8);
    const filtered = all.filter((s) => !s.clientId || s.clientId === selectedCompanyId);
    return (filtered.length > 0 ? filtered : all).slice(0, 8);
  }, [state.signedDocuments, selectedCompanyId]);

  const handleHistoryPreview = async (item: SignedDocumentLogItem) => {
    const doc = state.d.find((d) => d.id === item.signedDocId);
    if (!doc) {
      onNotify('Arquivo assinado não localizado na biblioteca.');
      return;
    }
    onPreviewFile({
      mode: 'preview',
      name: doc.nome,
      url: doc.url,
      aid: doc.aid,
      docId: doc.id,
      driveWebViewLink: doc.driveWebViewLink,
    });
  };

  const handleHistoryDownload = async (item: SignedDocumentLogItem) => {
    const doc = state.d.find((d) => d.id === item.signedDocId);
    if (!doc) {
      onNotify('Arquivo assinado não localizado.');
      return;
    }
    try {
      const result = await downloadDocumentWithRecovery(state, {
        name: doc.nome,
        url: doc.url,
        aid: doc.aid,
        docId: doc.id,
        driveWebViewLink: doc.driveWebViewLink,
      });
      if (result.recovered) {
        onNotify(`Arquivo "${result.effectiveName}" restaurado e baixado com sucesso.`, true);
      }
    } catch {
      onNotify('Conteúdo do PDF indisponível.');
    }
  };

  return (
    <div className="space-y-3">
      {/* Sleek Single-Row Header Bar */}
      <div className="rounded-2xl border border-[#DCE3EE] dark:border-[#1E324F] bg-white dark:bg-[#0F1E34] px-4 py-2.5 flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="h-8 w-8 rounded-lg bg-[#0B1F40] text-[#ECC662] dark:bg-[#1A2D4D] flex items-center justify-center shrink-0">
            <PenTool className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <h3 className="text-sm font-extrabold text-[#0B1F40] dark:text-[#F1F3F8] leading-tight truncate">
              Certificação e Assinatura Digital
            </h3>
            <p className="text-[11px] text-[#5A6A85] dark:text-[#94A8C7] truncate">
              A1 permanente criptografado · A3 com validação no dispositivo físico
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div
            role="tablist"
            aria-label="Seções de Certificação e Assinatura Digital"
            className="inline-flex rounded-lg border border-[#DCE3EE] dark:border-[#223654] bg-[#F3F6FA] dark:bg-[#0A1526] p-0.5"
          >
            <button
              type="button"
              role="tab"
              aria-selected={workspaceView === 'assinar'}
              data-testid="hub-view-assinar-tab"
              onClick={() => setWorkspaceView('assinar')}
              className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-md text-xs font-bold whitespace-nowrap transition cursor-pointer ${
                workspaceView === 'assinar'
                  ? 'bg-[#0B1F40] dark:bg-[#D4A437] text-white dark:text-[#1A1305]'
                  : 'text-[#4B5A73] dark:text-[#A5B6CE]'
              }`}
            >
              <PenTool className="h-3.5 w-3.5" />
              Assinar Documentos
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={workspaceView === 'certificados'}
              data-testid="hub-view-certificados-tab"
              onClick={() => setWorkspaceView('certificados')}
              className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-md text-xs font-bold whitespace-nowrap transition cursor-pointer ${
                workspaceView === 'certificados'
                  ? 'bg-[#0B1F40] dark:bg-[#D4A437] text-white dark:text-[#1A1305]'
                  : 'text-[#4B5A73] dark:text-[#A5B6CE]'
              }`}
            >
              <KeyRound className="h-3.5 w-3.5" />
              Certificados &amp; Segurança
              {certAlertSummary.totalConfigured > 0 && (
                certAlertSummary.expiredCount + certAlertSummary.errorCount > 0 ? (
                  <ShieldAlert
                    className={`h-3.5 w-3.5 ${
                      workspaceView === 'certificados'
                        ? 'text-[#FCA5A5] dark:text-[#991B1B]'
                        : 'text-[#DC2626] dark:text-[#F87171]'
                    }`}
                    aria-label="Há certificados vencidos ou com erro"
                  />
                ) : certAlertSummary.expiringCount > 0 ? (
                  <AlertTriangle
                    className={`h-3.5 w-3.5 ${
                      workspaceView === 'certificados'
                        ? 'text-[#FDBA74] dark:text-[#9A3412]'
                        : 'text-[#EA580C] dark:text-[#FB923C]'
                    }`}
                    aria-label="Há certificados próximos do vencimento"
                  />
                ) : (
                  <CheckCircle2
                    className={`h-3.5 w-3.5 ${
                      workspaceView === 'certificados'
                        ? 'text-[#86EFAC] dark:text-[#166534]'
                        : 'text-[#16A34A] dark:text-[#4ADE80]'
                    }`}
                    aria-label="Todos os certificados dentro da validade"
                  />
                )
              )}
            </button>
          </div>

          {workspaceView === 'assinar' && (
            <div className="inline-flex rounded-lg border border-[#DCE3EE] dark:border-[#223654] bg-[#F3F6FA] dark:bg-[#0A1526] p-0.5">
              <button
                type="button"
                onClick={() => setSigningMode('single')}
                className={`px-2.5 py-1 rounded-md text-xs font-bold whitespace-nowrap transition cursor-pointer ${
                  signingMode === 'single'
                    ? 'bg-white dark:bg-[#172844] text-[#0B1F40] dark:text-[#F1F3F8] shadow-xs'
                    : 'text-[#4B5A73] dark:text-[#A5B6CE]'
                }`}
              >
                Documento Único
              </button>
              <button
                type="button"
                onClick={() => setSigningMode('batch')}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-bold whitespace-nowrap transition cursor-pointer ${
                  signingMode === 'batch'
                    ? 'bg-white dark:bg-[#172844] text-[#0B1F40] dark:text-[#F1F3F8] shadow-xs'
                    : 'text-[#4B5A73] dark:text-[#A5B6CE]'
                }`}
              >
                <FileStack className="h-3.5 w-3.5" />
                Em Lote
              </button>
            </div>
          )}
        </div>
      </div>

      {workspaceView === 'certificados' ? (
        <CertificateVaultSection
          state={state}
          canConfigure={canConfigure}
          actorName={effectiveActorName}
          actorRole={actorRole}
          initialCertificates={hostedA1Certs}
          onUpdateState={onUpdateState}
          onPreviewFile={onPreviewFile}
          onNotify={onNotify}
          onCertificatesChanged={(list) => {
            setHostedA1Certs(list);
            const matched = matchCompanyA1Certificate(list, {
              id: selectedCompany?.id,
              nome: selectedCompany?.nome,
              doc: selectedCompany?.doc,
            }).certificate;
            if (matched) {
              setSelectedCertValue(`a1:${matched.id}`);
            }
          }}
        />
      ) : (
        <>

      {/* Post-Signature Action Bar: Abrir, Salvar, Enviar, Excluir */}
      {lastSigned && signingMode === 'single' && (
        <SignedDocumentSendBar
          fileName={lastSigned.signedFileName}
          companyName={lastSigned.companyName}
          signerName={lastSigned.signerName}
          protocolo={lastSigned.protocolo}
          signedAtDisplay={formatSignatureTimestampBr(lastSigned.signedAtIso)}
          clientEmail={lastSigned.clientEmail}
          clientPhone={lastSigned.clientPhone}
          canSendToPortal={Boolean(lastSigned.companyId)}
          sentToPortal={lastSigned.sentToPortal}
          savedInSystem={Boolean(lastSigned.signedDocId)}
          availableCompanies={activeClients.map((c) => ({ id: c.id, nome: c.nome }))}
          canDelete={canDelete}
          onOpenPdf={() =>
            onPreviewFile({
              mode: 'preview',
              name: lastSigned.signedFileName,
              url: '',
              blob: lastSigned.signedPdfBlob,
              aid: lastSigned.signedDocAid,
              docId: lastSigned.signedDocId,
            })
          }
          onSavePdf={() =>
            void handleSaveSignedPdfFile(lastSigned.signedFileName, lastSigned.signedPdfBlob)
          }
          onSaveToCompany={handleSaveLastSignedToCompany}
          onSendToPortal={() =>
            handleSendToClientPortal({
              companyId: lastSigned.companyId,
              signedDocId: lastSigned.signedDocId,
              signedFileName: lastSigned.signedFileName,
              protocolo: lastSigned.protocolo,
            })
          }
          onDeleteSigned={() =>
            handleDeleteSignedDocument({
              protocolo: lastSigned.protocolo,
              logId: lastSigned.logId,
              signedDocId: lastSigned.signedDocId,
              auditDocId: lastSigned.auditDocId,
              signedDocAid: lastSigned.signedDocAid,
              auditDocAid: lastSigned.auditDocAid,
              fileName: lastSigned.signedFileName,
            })
          }
          onDownloadAudit={() =>
            void triggerDownload(lastSigned.auditFileName, lastSigned.auditPdfBlob)
          }
          onCopySummary={(text) => void handleCopySummary(text)}
        />
      )}

      {/* Top 2-Column Controls: 1. Document Source (System / Computer) + 2. Quick-Scroll Certificate Picker */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Card 1: Document Source */}
        <section className="rounded-2xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] p-4 space-y-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-xs font-extrabold text-[#0B1F40] dark:text-[#F1F3F8] flex items-center gap-1.5">
              <FileText className="h-3.5 w-3.5 text-[#8C6A12] dark:text-[#ECC662]" />
              <span>1. Escolher Documento</span>
            </div>

            {signingMode === 'single' && (
              <div
                role="tablist"
                aria-label="Origem do documento"
                className="inline-flex rounded-lg border border-[#E0E4EC] dark:border-[#22314D] bg-[#F1F3F9] dark:bg-[#0A1526] p-0.5"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={docOrigin === 'sistema'}
                  data-testid="origin-sistema-tab"
                  onClick={() => {
                    setDocOrigin('sistema');
                    setLastSigned(null);
                  }}
                  className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-md text-xs font-bold transition cursor-pointer ${
                    docOrigin === 'sistema'
                      ? 'bg-white dark:bg-[#172844] text-[#0B1F40] dark:text-[#F1F3F8] shadow-xs'
                      : 'text-[#4B5A73] dark:text-[#B3BFD3]'
                  }`}
                >
                  <FolderOpen className="h-3.5 w-3.5 text-[#8C6A12] dark:text-[#ECC662]" />
                  Do Sistema
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={docOrigin === 'computador'}
                  data-testid="origin-computador-tab"
                  onClick={() => {
                    setDocOrigin('computador');
                    setLastSigned(null);
                  }}
                  className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-md text-xs font-bold transition cursor-pointer ${
                    docOrigin === 'computador'
                      ? 'bg-white dark:bg-[#172844] text-[#0B1F40] dark:text-[#F1F3F8] shadow-xs'
                      : 'text-[#4B5A73] dark:text-[#B3BFD3]'
                  }`}
                >
                  <HardDriveUpload className="h-3.5 w-3.5 text-[#8C6A12] dark:text-[#ECC662]" />
                  Do Computador
                </button>
              </div>
            )}
          </div>

          {signingMode === 'batch' ? (
            <div className="space-y-3">
              <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
                Empresa do lote
                <select
                  value={selectedCompanyId}
                  onChange={(e) => setSelectedCompanyId(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F8FAFD] dark:bg-[#0D192D] px-3 py-2 text-xs font-semibold text-[#0B1F40] dark:text-[#F1F3F8]"
                >
                  {activeClients.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.nome}
                    </option>
                  ))}
                </select>
              </label>

              <StudioBatchQueuePanel
                availableItems={batchAvailableItems}
                selectedIds={selectedBatchIds}
                previewItemId={batchPreviewItem?.id || ''}
                running={batchRunning}
                progress={batchProgress}
                itemStates={batchItemStates}
                onToggleItem={(id) =>
                  setSelectedBatchIds((prev) =>
                    prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
                  )
                }
                onToggleSelectAll={() =>
                  setSelectedBatchIds((prev) =>
                    prev.length === batchAvailableItems.length
                      ? []
                      : batchAvailableItems.map((i) => i.id),
                  )
                }
                onAddLocalFiles={(files) => void handleAddBatchLocalFiles(files)}
                onRemoveLocalItem={(id) => {
                  setBatchLocalItems((prev) => prev.filter((i) => i.id !== id));
                  setSelectedBatchIds((prev) => prev.filter((x) => x !== id));
                }}
                onClearLocalItems={() => setBatchLocalItems([])}
                onSelectPreviewItem={setBatchPreviewItemId}
                onDownloadSignedItem={(st) => {
                  if (st.signedPdfBlob && st.signedFileName) {
                    void triggerDownload(st.signedFileName, st.signedPdfBlob);
                  }
                }}
                onPreviewSignedItem={(st) => {
                  if (st.signedPdfBlob && st.signedFileName) {
                    onPreviewFile({
                      mode: 'preview',
                      name: st.signedFileName,
                      url: '',
                      blob: st.signedPdfBlob,
                    });
                  }
                }}
              />
            </div>
          ) : docOrigin === 'sistema' ? (
            <div className="space-y-3">
              <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
                Empresa
                <select
                  aria-label="Selecionar empresa"
                  value={selectedCompanyId}
                  onChange={(e) => {
                    setSelectedCompanyId(e.target.value);
                    setLastSigned(null);
                  }}
                  className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F8FAFD] dark:bg-[#0D192D] px-3 py-2 text-xs font-semibold text-[#0B1F40] dark:text-[#F1F3F8]"
                >
                  {activeClients.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.nome}
                    </option>
                  ))}
                </select>
              </label>

              <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
                Documento ou contrato do sistema
                <select
                  aria-label="Selecionar documento do sistema"
                  value={selectedDocId}
                  onChange={(e) => {
                    setSelectedDocId(e.target.value);
                    setLastSigned(null);
                  }}
                  className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F8FAFD] dark:bg-[#0D192D] px-3 py-2 text-xs font-semibold text-[#0B1F40] dark:text-[#F1F3F8]"
                >
                  {companyDocuments.length === 0 ? (
                    <option value="">Nenhum PDF ou contrato cadastrado para esta empresa</option>
                  ) : (
                    companyDocuments.map((doc) => (
                      <option key={doc.id} value={doc.id}>
                        {doc.label}
                      </option>
                    ))
                  )}
                </select>
              </label>

              {companyDocuments.length === 0 && (
                <div className="rounded-xl border border-dashed border-[#CBD4E1] dark:border-[#2B3D5E] bg-[#F8FAFD] dark:bg-[#0D192D] px-3 py-2.5 text-xs text-[#4B5A73] dark:text-[#B3BFD3] flex items-center justify-between gap-2">
                  <span>Esta empresa não possui PDF salvo ainda.</span>
                  <button
                    type="button"
                    onClick={() => setDocOrigin('computador')}
                    className="font-extrabold text-[#8C6A12] dark:text-[#ECC662] hover:underline cursor-pointer shrink-0"
                  >
                    Enviar do computador →
                  </button>
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-3">
              <div className="rounded-xl border-2 border-dashed border-[#CBD4E1] dark:border-[#2B3D5E] bg-[#F8FAFD] dark:bg-[#0D192D] p-4 text-center space-y-2">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="application/pdf,.pdf"
                  onChange={(e) => void handleSelectLocalPdf(e)}
                  className="hidden"
                />
                <div className="text-xs font-bold text-[#0B1F40] dark:text-[#F1F3F8]">
                  {localPdfFileName ? (
                    <span className="inline-flex items-center gap-1.5 text-[#0E7A4F] dark:text-[#4CC38A]">
                      <CheckCircle2 className="h-4 w-4" />
                      {localPdfFileName}
                    </span>
                  ) : (
                    'Selecione um documento PDF do seu computador'
                  )}
                </div>
                <button
                  type="button"
                  data-testid="pick-computer-pdf-btn"
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#0B1F40] dark:bg-[#D4A437] text-white dark:text-[#1A1305] px-4 py-2 text-xs font-extrabold hover:brightness-110 transition cursor-pointer"
                >
                  <HardDriveUpload className="h-3.5 w-3.5" />
                  {localPdfFileName ? 'Trocar arquivo PDF' : 'Escolher PDF do Computador'}
                </button>
              </div>

              <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
                Vincular a uma empresa (opcional — permite enviar ao Portal do Cliente)
                <select
                  aria-label="Vincular empresa opcional"
                  value={selectedCompanyId}
                  onChange={(e) => setSelectedCompanyId(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F8FAFD] dark:bg-[#0D192D] px-3 py-2 text-xs font-semibold text-[#0B1F40] dark:text-[#F1F3F8]"
                >
                  <option value="">Sem vínculo (apenas assinar e baixar/enviar)</option>
                  {activeClients.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.nome}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          )}
        </section>

        {/* Card 2: Quick-Scroll Certificate Selector */}
        <section className="rounded-2xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] p-4 space-y-3">
          <QuickCertificateScrollPicker
            items={quickCertItems}
            selectedValue={selectedQuickCert?.value || ''}
            alertDays={certificateAlertDays}
            onSelect={(item) => {
              setSelectedCertValue(item.value);
              setErrorMsg('');
            }}
            onOpenConfig={() => setWorkspaceView('certificados')}
            onGenerateDemoA1={canConfigure ? () => void handleQuickDemoA1() : undefined}
            generatingDemo={generatingDemoA1}
            loading={loadingCerts}
          />

          {/* Honest A3 Hardware-Token Compliance Strip — shown ONLY when Token A3 is selected */}
          {certMode === 'a3' && (
            <div
              data-testid="studio-a3-compliance-panel"
              className="rounded-xl border border-[#D4A437]/45 bg-[#FDF9EC] dark:bg-[#1F1A0E] p-3 space-y-2.5"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-extrabold text-[#7A590C] dark:text-[#F4CA64]">
                  <Usb className="h-3.5 w-3.5" />
                  Token / Cartão A3 — Autenticação Física Obrigatória
                </span>
                <button
                  type="button"
                  disabled={probingA3}
                  onClick={async () => {
                    setProbingA3(true);
                    try {
                      setA3Probe(await probeLocalA3Agent());
                    } finally {
                      setProbingA3(false);
                    }
                  }}
                  className="inline-flex items-center gap-1 text-[11px] font-bold text-[#8C6A12] dark:text-[#ECC662] hover:underline cursor-pointer disabled:opacity-60"
                >
                  <RefreshCw className={`h-3 w-3 ${probingA3 ? 'animate-spin' : ''}`} />
                  {probingA3 ? 'Verificando...' : 'Verificar dispositivo A3'}
                </button>
              </div>
              <p className="text-[11px] leading-relaxed text-[#5C4612] dark:text-[#E7D3A3]">
                O certificado A3 exige autenticação e autorização direta no token USB, cartão inteligente ou nuvem homologada a cada utilização. Para preservar a validade jurídica ICP-Brasil, o sistema <strong>não simula assinaturas A3</strong>.
              </p>
              {a3Probe && (
                <div
                  className={`rounded-lg border px-2.5 py-1.5 text-[11px] font-semibold ${
                    a3Probe.detected
                      ? 'border-[#0E7A4F]/40 bg-[#ECF9F4] text-[#0E7A4F]'
                      : 'border-[#D4A437]/40 bg-white/80 dark:bg-[#14110A] text-[#6B5010] dark:text-[#E7C66C]'
                  }`}
                >
                  {a3Probe.message}
                </div>
              )}
              <label className="block text-[11px] font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
                Titular do Certificado A3 (para registro de auditoria)
                <input
                  type="text"
                  value={a3SignerName}
                  onChange={(e) => setA3SignerName(e.target.value)}
                  placeholder="Nome completo do titular do Token A3"
                  className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#0D192D] px-3 py-1.5 text-xs font-normal text-[#0B1F40] dark:text-[#F1F3F8]"
                />
              </label>
            </div>
          )}
        </section>
      </div>

      {/* Validity Alert when certificate is expired / invalid / expiring soon */}
      {selectedQuickCert &&
        (!activeCertValidity.canSign || activeCertValidity.status === 'expirando') && (
          <CertificateValidityAlert report={activeCertValidity} />
        )}

      {/* Main Positioning Canvas + Sign Action Panel */}
      <form
        onSubmit={handleSignDocument}
        className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start"
      >
        {/* Left: Interactive PDF Signature Placement */}
        <section className="xl:col-span-8 rounded-2xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-xs font-extrabold text-[#0B1F40] dark:text-[#F1F3F8] flex items-center gap-1.5">
              <PenTool className="h-3.5 w-3.5 text-[#8C6A12] dark:text-[#ECC662]" />
              <span>3. Posicionar Local da Assinatura</span>
            </div>
            {activePdfName && (
              <span className="text-[11px] font-semibold text-[#4B5A73] dark:text-[#B3BFD3] truncate max-w-xs">
                {activePdfName}
              </span>
            )}
          </div>

          {loadingPdf ? (
            <div className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F8FAFD] dark:bg-[#0D192D] py-16 flex flex-col items-center justify-center gap-2 text-xs text-[#4B5A73] dark:text-[#B3BFD3]">
              <Loader2 className="h-5 w-5 animate-spin text-[#D4A437]" />
              <span>Carregando pré-visualização do documento...</span>
            </div>
          ) : activePdfBytes ? (
            <PdfSignaturePlacementCanvas
              simplified
              pdfBytes={activePdfBytes}
              placement={placement}
              onChange={setPlacement}
              signerPreviewName={signerPreviewName}
              signerPreviewDoc={signerPreviewDoc}
              methodLabel={certMode === 'a1' ? 'Certificado A1' : 'Token / Cartão A3'}
              onPageCountDetected={setTotalPages}
              onPageDimensionsDetected={setPageDims}
            />
          ) : (
            <div className="rounded-xl border border-dashed border-[#CBD4E1] dark:border-[#2B3D5E] bg-[#F8FAFD] dark:bg-[#0D192D] py-16 px-6 text-center space-y-2">
              <FileText className="h-8 w-8 mx-auto text-[#8C6A12]/60 dark:text-[#ECC662]/60" />
              <div className="text-sm font-extrabold text-[#0B1F40] dark:text-[#F1F3F8]">
                Nenhum documento selecionado
              </div>
              <p className="text-xs text-[#4B5A73] dark:text-[#B3BFD3]">
                Escolha um documento do sistema ou carregue um PDF do computador acima para visualizar e posicionar a assinatura.
              </p>
            </div>
          )}
        </section>

        {/* Right: Concise Action Card — 4. Sign & Download/Send */}
        <aside className="xl:col-span-4 rounded-2xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] p-4 space-y-4">
          <div className="flex items-center gap-2 border-b border-[#E0E4EC] dark:border-[#22314D] pb-3">
            <ShieldCheck className="h-4 w-4 text-[#8C6A12] dark:text-[#ECC662]" />
            <h4 className="text-xs font-extrabold uppercase tracking-wide text-[#0B1F40] dark:text-[#F1F3F8]">
              4. Assinar e Enviar
            </h4>
          </div>

          <div className="space-y-2.5 text-xs">
            <div className="rounded-xl bg-[#F8FAFD] dark:bg-[#0D192D] border border-[#E0E4EC] dark:border-[#22314D] p-3 space-y-2">
              <div className="flex items-start justify-between gap-2">
                <span className="text-[#4B5A73] dark:text-[#9AB0CC]">Documento</span>
                <strong className="text-right text-[#0B1F40] dark:text-[#F1F3F8] truncate max-w-[190px]">
                  {signingMode === 'batch'
                    ? `${selectedBatchQueueItems.length} arquivo(s) no lote`
                    : activePdfName || 'Não selecionado'}
                </strong>
              </div>

              {selectedCompany && (
                <div className="flex items-start justify-between gap-2">
                  <span className="text-[#4B5A73] dark:text-[#9AB0CC]">Empresa</span>
                  <strong className="text-right text-[#0B1F40] dark:text-[#F1F3F8] truncate max-w-[190px] inline-flex items-center gap-1">
                    <Building2 className="h-3 w-3 text-[#8C6A12] dark:text-[#ECC662] shrink-0" />
                    {selectedCompany.nome}
                  </strong>
                </div>
              )}

              <div className="flex items-start justify-between gap-2">
                <span className="text-[#4B5A73] dark:text-[#9AB0CC]">Certificado</span>
                <strong className="text-right text-[#0B1F40] dark:text-[#F1F3F8] truncate max-w-[190px]">
                  {selectedQuickCert
                    ? `${selectedQuickCert.title} (${selectedQuickCert.kind.toUpperCase()})`
                    : 'Nenhum'}
                </strong>
              </div>

              {selectedQuickCert && (
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[#4B5A73] dark:text-[#9AB0CC]">Vencimento</span>
                  <span
                    className={`inline-flex items-center gap-1 font-mono-num font-bold ${
                      !selectedQuickCert.canSign
                        ? 'text-[#C62828] dark:text-[#FCA5A5]'
                        : selectedQuickCert.validityStatus === 'expirando'
                          ? 'text-[#9A6700] dark:text-[#F4CA64]'
                          : 'text-[#0E7A4F] dark:text-[#4CC38A]'
                    }`}
                  >
                    <Calendar className="h-3 w-3" />
                    {selectedQuickCert.expirationDateBr}
                  </span>
                </div>
              )}

              <div className="flex items-center justify-between gap-2">
                <span className="text-[#4B5A73] dark:text-[#9AB0CC]">Local no PDF</span>
                <span className="font-mono-num font-bold text-[#0B1F40] dark:text-[#F1F3F8] text-right">
                  {exactCoordsSummary}
                </span>
              </div>
            </div>

            {errorMsg && (
              <div
                role="alert"
                className="rounded-xl border border-[#D64545]/50 bg-[#FEF2F2] dark:bg-[#2B1216] px-3 py-2 text-xs font-bold text-[#B03A2E] dark:text-[#FCA5A5]"
              >
                {errorMsg}
              </div>
            )}

            {signingMode === 'single' ? (
              certMode === 'a3' ? (
                <div className="space-y-2.5">
                  <input
                    ref={a3SignedImportRef}
                    type="file"
                    accept="application/pdf,.pdf"
                    onChange={(e) => void handleImportExternallySignedA3Pdf(e)}
                    className="hidden"
                  />
                  <button
                    type="button"
                    data-testid="studio-a3-export-btn"
                    disabled={!activePdfBytes || !activeCertValidity.canSign}
                    onClick={() => void handleExportPdfForA3()}
                    className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-[#0B1F40] dark:bg-[#D4A437] text-white dark:text-[#1A1305] px-4 py-2.5 text-xs font-extrabold hover:brightness-110 transition cursor-pointer shadow-sm disabled:opacity-45 disabled:cursor-not-allowed"
                  >
                    <Download className="h-4 w-4" />
                    1. Exportar PDF p/ Assinar no Token A3
                  </button>
                  <button
                    type="button"
                    data-testid="studio-a3-import-btn"
                    disabled={importingA3Signed || !activeCertValidity.canSign}
                    onClick={() => a3SignedImportRef.current?.click()}
                    className="w-full inline-flex items-center justify-center gap-2 rounded-xl border border-[#0E7A4F] bg-[#ECF9F4] dark:bg-[#0F2C22] text-[#0E7A4F] dark:text-[#4CC38A] px-4 py-2.5 text-xs font-extrabold hover:brightness-95 transition cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                  >
                    {importingA3Signed ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" />
                        Registrando PDF assinado...
                      </>
                    ) : (
                      <>
                        <Upload className="h-4 w-4" />
                        2. Importar PDF Assinado pelo Token A3
                      </>
                    )}
                  </button>
                  <p className="text-[11px] leading-relaxed text-[#4B5A73] dark:text-[#9AB0CC]">
                    Assine no Assinador Serpro, Gov.br ou software do seu token/cartão A3 e importe o PDF final para manter a validade jurídica ICP-Brasil e a trilha de auditoria.
                  </p>
                </div>
              ) : (
                <div className="space-y-2">
                  <button
                    type="submit"
                    data-testid="studio-sign-document-btn"
                    disabled={signing || !singleReadiness.ready}
                    className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-[#0B1F40] dark:bg-[#D4A437] text-white dark:text-[#1A1305] px-4 py-3 text-sm font-extrabold hover:brightness-110 transition cursor-pointer shadow-sm disabled:opacity-45 disabled:cursor-not-allowed"
                  >
                    {signing ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" />
                        Assinando com A1...
                      </>
                    ) : (
                      <>
                        <PenTool className="h-4 w-4" />
                        Assinar Documento (A1 Automático)
                      </>
                    )}
                  </button>

                  {!singleReadiness.ready && singleReadiness.reason && (
                    <p className="text-[11px] text-center text-[#4B5A73] dark:text-[#9AB0CC]">
                      {singleReadiness.reason}
                    </p>
                  )}
                </div>
              )
            ) : certMode === 'a3' ? (
              <div className="rounded-xl border border-[#D4A437]/45 bg-[#FDF9EC] dark:bg-[#1F1A0E] p-3 space-y-2.5 text-xs">
                <div className="font-extrabold text-[#7A590C] dark:text-[#F4CA64]">
                  Lote automático disponível apenas para Certificado A1
                </div>
                <p className="text-[11px] leading-relaxed text-[#5C4612] dark:text-[#E7D3A3]">
                  O Token/Cartão A3 requer autenticação física no dispositivo a cada operação. Para assinar vários documentos automaticamente, selecione um Certificado A1 válido.
                </p>
                {validA1Cert ? (
                  <button
                    type="button"
                    onClick={() => setSelectedCertValue(`a1:${validA1Cert.id}`)}
                    className="w-full inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#0B1F40] dark:bg-[#D4A437] text-white dark:text-[#1A1305] px-3 py-2 text-xs font-extrabold cursor-pointer"
                  >
                    <KeyRound className="h-3.5 w-3.5" />
                    Usar Certificado A1 ({validA1Cert.label})
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => setWorkspaceView('certificados')}
                    className="w-full inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#0B1F40] dark:bg-[#D4A437] text-white dark:text-[#1A1305] px-3 py-2 text-xs font-extrabold cursor-pointer"
                  >
                    <Settings2 className="h-3.5 w-3.5" />
                    Cadastrar Certificado A1
                  </button>
                )}
              </div>
            ) : (
              <div className="space-y-2">
                <button
                  type="button"
                  disabled={batchRunning || !batchReadiness.ready}
                  onClick={() => void handleRunBatchSigning()}
                  className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-[#0B1F40] dark:bg-[#D4A437] text-white dark:text-[#1A1305] px-4 py-3 text-sm font-extrabold hover:brightness-110 transition cursor-pointer shadow-sm disabled:opacity-45 disabled:cursor-not-allowed"
                >
                  {batchRunning ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      Assinando lote ({batchProgress?.completedCount || 0}/
                      {batchProgress?.total || 0})...
                    </>
                  ) : (
                    <>
                      <FileStack className="h-4 w-4" />
                      Assinar {selectedBatchQueueItems.length} Documento(s) com A1
                    </>
                  )}
                </button>

                {lastBatchResult && lastBatchResult.succeeded.length > 0 && (
                  <button
                    type="button"
                    onClick={() => void handleDownloadBatchZip()}
                    className="w-full inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#0E7A4F] text-white px-4 py-2.5 text-xs font-extrabold hover:brightness-110 transition cursor-pointer"
                  >
                    <Archive className="h-3.5 w-3.5" />
                    Baixar Lote Assinado (.zip)
                  </button>
                )}
              </div>
            )}
          </div>
        </aside>
      </form>

      {/* Compact Recent Signed History */}
      {recentSigned.length > 0 && (
        <section className="rounded-2xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h4 className="text-xs font-extrabold uppercase tracking-wide text-[#0B1F40] dark:text-[#F1F3F8]">
              Documentos Assinados Recentemente
            </h4>
            <span className="font-mono-num text-[11px] text-[#4B5A73] dark:text-[#9AB0CC]">
              {recentSigned.length} registro(s)
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-[#E0E4EC] dark:border-[#22314D] text-left text-[11px] text-[#4B5A73] dark:text-[#9AB0CC]">
                  <th className="py-2 pr-3 font-bold">Documento</th>
                  <th className="py-2 pr-3 font-bold">Empresa</th>
                  <th className="py-2 pr-3 font-bold">Certificado</th>
                  <th className="py-2 pr-3 font-bold">Data</th>
                  <th className="py-2 text-right font-bold">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E0E4EC] dark:divide-[#22314D]">
                {recentSigned.map((item) => {
                  const docInState = state.d.find((d) => d.id === item.signedDocId);
                  const alreadyInPortal = Boolean(docInState?.vis);
                  return (
                    <tr key={item.id}>
                      <td className="py-2.5 pr-3 font-bold text-[#0B1F40] dark:text-[#F1F3F8]">
                        {item.signedDocName}
                      </td>
                      <td className="py-2.5 pr-3 text-[#4B5A73] dark:text-[#B3BFD3]">
                        {item.clientName}
                      </td>
                      <td className="py-2.5 pr-3">
                        <span className="rounded px-1.5 py-0.5 text-[10px] font-extrabold uppercase bg-[#0B1F40]/10 dark:bg-[#1E3356] text-[#0B1F40] dark:text-[#DCE6F5]">
                          {item.metodo === 'a1' ? 'A1' : item.metodo === 'a3' ? 'A3' : 'Eletr.'}
                        </span>
                      </td>
                      <td className="py-2.5 pr-3 font-mono-num text-[#4B5A73] dark:text-[#B3BFD3]">
                        {formatDate(item.assinadoEmIso.slice(0, 10))}
                      </td>
                      <td className="py-2.5 text-right">
                        <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => void handleHistoryPreview(item)}
                            className="inline-flex items-center gap-1 rounded-lg border border-[#E0E4EC] dark:border-[#22314D] px-2 py-1 text-[11px] font-bold text-[#0B1F40] dark:text-[#DCE6F5] hover:border-[#D4A437] cursor-pointer"
                          >
                            <Eye className="h-3 w-3" />
                            Abrir
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleHistoryDownload(item)}
                            className="inline-flex items-center gap-1 rounded-lg border border-[#E0E4EC] dark:border-[#22314D] px-2 py-1 text-[11px] font-bold text-[#0B1F40] dark:text-[#DCE6F5] hover:border-[#D4A437] cursor-pointer"
                          >
                            <Save className="h-3 w-3" />
                            Salvar
                          </button>
                          {item.clientId && item.signedDocId && (
                            <button
                              type="button"
                              disabled={alreadyInPortal}
                              onClick={() =>
                                handleSendToClientPortal({
                                  companyId: item.clientId,
                                  signedDocId: item.signedDocId,
                                  signedFileName: item.signedDocName,
                                  protocolo: item.protocolo,
                                })
                              }
                              className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-bold ${
                                alreadyInPortal
                                  ? 'bg-[#0E7A4F]/15 text-[#0E7A4F] dark:text-[#4CC38A] cursor-default'
                                  : 'bg-[#0E7A4F] text-white hover:brightness-110 cursor-pointer'
                              }`}
                            >
                              <Send className="h-3 w-3" />
                              {alreadyInPortal ? 'Enviado' : 'Enviar'}
                            </button>
                          )}
                          {canDelete && (
                            <button
                              type="button"
                              onClick={() =>
                                void handleDeleteSignedDocument({
                                  protocolo: item.protocolo,
                                  logId: item.id,
                                  signedDocId: item.signedDocId,
                                  auditDocId: item.auditDocId,
                                  fileName: item.signedDocName,
                                })
                              }
                              aria-label={`Excluir ${item.signedDocName}`}
                              className="inline-flex items-center gap-1 rounded-lg border border-[#D64545]/40 px-2 py-1 text-[11px] font-bold text-[#B03A2E] dark:text-[#FCA5A5] hover:bg-[#FEF2F2] dark:hover:bg-[#33181D] cursor-pointer"
                            >
                              <Trash2 className="h-3 w-3" />
                              Excluir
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
        </section>
      )}
        </>
      )}
    </div>
  );
}
