import { ChangeEvent, FormEvent, Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertOctagon,
  AlertTriangle,
  CheckCircle2,
  FileText,
  History,
  KeyRound,
  Lock,
  Plus,
  RefreshCw,
  ScrollText,
  Search,
  Sparkles,
  Star,
  Trash2,
  Upload,
  Usb,
  X,
} from 'lucide-react';
import {
  A3SigningPreferences,
  AppState,
  CertificateReplacementRecord,
  CertificateUsageAction,
  CertificateUsageLogEntry,
  HostedA1CertificateMeta,
} from '../types/apex';
import {
  clampCertificateAlertDays,
  formatCertificateDateBr,
  getCertificateSituationCategory,
  summarizeCertificateAlerts,
  validateA1Certificate,
  validateA3Certificate,
} from '../utils/certificateValidity';
import { formatExpirationDateBr } from '../utils/quickCertificatePicker';
import {
  CERTIFICATES_UPDATED_EVENT,
  createDemoHostedA1Certificate,
  deleteHostedA1Certificate,
  listCertificateUsageLogs,
  listHostedA1Certificates,
  recordA3CertificateAuditLog,
  replaceHostedA1Certificate,
  setDefaultHostedA1Certificate,
  uploadHostedA1Certificate,
} from '../utils/pdfSignatureStamp';
import { generateCertificatesRelationPdf } from '../utils/certificatesReportPdf';
import { buildPdfPreviewTarget } from '../utils/confirmDelete';
import { triggerDownload } from '../utils/storage';
import { uid } from '../utils/format';
import { useConfirmAction } from './ConfirmDialogContext';
import { CertificateStatusIcon } from './CertificateStatusIcon';
import type { PreviewTarget } from './FilePreviewModal';

interface CertificateVaultSectionProps {
  state: AppState;
  compact?: boolean;
  canConfigure?: boolean;
  actorName?: string;
  actorRole?: string;
  initialCertificates?: HostedA1CertificateMeta[];
  onUpdateState: (updater: (prev: AppState) => AppState, auditAction?: string) => void;
  onPreviewFile?: (target: PreviewTarget) => void;
  onNotify: (msg: string, isOk?: boolean) => void;
  onCertificatesChanged?: (certs: HostedA1CertificateMeta[]) => void;
}

const ACTION_LABELS: Record<CertificateUsageAction, string> = {
  cadastro: 'Cadastro',
  substituicao: 'Substituição',
  assinatura_a1: 'Assinatura A1',
  preparo_a3: 'Preparo A3',
  importacao_a3: 'Importação A3',
  definir_padrao: 'Definir padrão',
  erro_validacao: 'Alerta / Bloqueio',
  exclusao: 'Exclusão',
};

const A3_PROVIDER_LABELS: Record<A3SigningPreferences['defaultProvider'], string> = {
  token_usb_pkcs11: 'Token USB / Cartão Smartcard (PKCS#11)',
  assinador_serpro: 'Assinador Serpro Desktop',
  gov_br_externo: 'Assinador Gov.br / Nuvem A3',
};

function formatDateTimeBr(iso?: string): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function getValidityDateToneClass(
  situation: 'valido' | 'proximo_vencimento' | 'vencido' | 'erro',
): string {
  switch (situation) {
    case 'vencido':
    case 'erro':
      return 'text-[#DC2626] dark:text-[#F87171]';
    case 'proximo_vencimento':
      return 'text-[#EA580C] dark:text-[#FB923C]';
    case 'valido':
    default:
      return 'text-[#0B1F40] dark:text-[#F1F3F8]';
  }
}

function formatCompactDaysSuffix(
  situation: 'valido' | 'proximo_vencimento' | 'vencido' | 'erro',
  daysRemaining: number | null,
): string {
  if (situation === 'vencido') {
    return daysRemaining !== null ? `-${Math.abs(daysRemaining)}d` : 'Vencido';
  }
  if (situation === 'erro') return 'Erro';
  if (daysRemaining === null) return '';
  return `${daysRemaining}d`;
}

function normalizeForDedup(value?: string): string {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]/gi, '')
    .toLowerCase();
}

function resolveDistinctSecondaryInfo(
  primaryLabel: string,
  companyName?: string,
  subjectCn?: string,
  documentNumber?: string,
): string {
  const normPrimary = normalizeForDedup(primaryLabel);
  const candidates = [companyName, subjectCn].filter((v): v is string => Boolean(v && v.trim()));
  for (const candidate of candidates) {
    const normCand = normalizeForDedup(candidate);
    if (!normCand) continue;
    // Skip if one contains a large overlap of the other (avoid repeating the same company/name)
    const minLen = Math.min(normPrimary.length, normCand.length);
    const prefixCheck = minLen >= 10 ? normPrimary.slice(0, 10) === normCand.slice(0, 10) : false;
    if (normPrimary.includes(normCand) || normCand.includes(normPrimary) || prefixCheck) {
      continue;
    }
    return candidate.trim();
  }
  if (documentNumber) {
    const docDigits = documentNumber.replace(/\D/g, '');
    if (docDigits && !normPrimary.includes(docDigits)) {
      return documentNumber.trim();
    }
  }
  return '';
}

export function CertificateVaultSection({
  state,
  compact = false,
  canConfigure = true,
  actorName,
  actorRole = 'admin',
  initialCertificates,
  onUpdateState,
  onPreviewFile,
  onNotify,
  onCertificatesChanged,
}: CertificateVaultSectionProps) {
  const { confirmDelete } = useConfirmAction();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const replaceFileInputRef = useRef<HTMLInputElement>(null);
  const onCertificatesChangedRef = useRef(onCertificatesChanged);
  onCertificatesChangedRef.current = onCertificatesChanged;
  const hasLoadedCertsOnceRef = useRef(Boolean(initialCertificates && initialCertificates.length > 0));

  const effectiveActorName =
    (actorName || state.config.prest.contador || state.config.prest.nome || 'Administrador').trim();
  const activeClients = useMemo(
    () => state.c.filter((c) => c.st !== 'inativo'),
    [state.c],
  );

  // Configurable expiration alert threshold in days (persisted in state.config.certificateAlertDays)
  const alertDays = clampCertificateAlertDays(state.config.certificateAlertDays);
  const [alertDaysDraft, setAlertDaysDraft] = useState(String(alertDays));

  useEffect(() => {
    setAlertDaysDraft(String(alertDays));
  }, [alertDays]);

  const commitAlertDays = (raw: string) => {
    if (!canConfigure) return;
    const clamped = clampCertificateAlertDays(raw);
    setAlertDaysDraft(String(clamped));
    if (clamped !== alertDays) {
      onUpdateState(
        (prev) => ({
          ...prev,
          config: {
            ...prev.config,
            certificateAlertDays: clamped,
          },
        }),
        `Alterou alerta de vencimento de certificados para ${clamped} dias`,
      );
    }
  };

  // Sub-view inside centralized certificate manager: Certificates vs Usage Logs
  const [innerTab, setInnerTab] = useState<'certificados' | 'logs'>('certificados');
  const [searchQuery, setSearchQuery] = useState('');

  // Hosted A1 state
  const [certs, setCerts] = useState<HostedA1CertificateMeta[]>(initialCertificates || []);
  const [usageLogs, setUsageLogs] = useState<CertificateUsageLogEntry[]>([]);
  const [loadingList, setLoadingList] = useState(!hasLoadedCertsOnceRef.current);
  const [loadingLogs, setLoadingLogs] = useState(false);

  // Collapsible forms (opened only when user requests)
  const [showAddA1Form, setShowAddA1Form] = useState(false);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [certLabel, setCertLabel] = useState('');
  const [certPassword, setCertPassword] = useState('');
  const [certCompanyId, setCertCompanyId] = useState('');
  const [uploading, setUploading] = useState(false);
  const [generatingDemo, setGeneratingDemo] = useState(false);
  const [uploadError, setUploadError] = useState('');

  // Replace A1 state
  const [replacingCert, setReplacingCert] = useState<HostedA1CertificateMeta | null>(null);
  const [replaceFile, setReplaceFile] = useState<File | null>(null);
  const [replaceLabel, setReplaceLabel] = useState('');
  const [replacePassword, setReplacePassword] = useState('');
  const [replaceReason, setReplaceReason] = useState('Renovação de certificado digital');
  const [replaceCompanyId, setReplaceCompanyId] = useState('');
  const [replacingBusy, setReplacingBusy] = useState(false);
  const [replaceError, setReplaceError] = useState('');

  // Expanded replacement history per certificate ID
  const [expandedHistoryId, setExpandedHistoryId] = useState<string | null>(null);

  // Token A3 configuration state
  const savedA3 = state.config.a3Preferences;
  const hasSavedA3 = Boolean(
    savedA3 &&
      (savedA3.defaultSignerName?.trim() ||
        savedA3.defaultValidTo?.trim() ||
        savedA3.defaultIssuerCn?.trim() ||
        savedA3.defaultSignerDoc?.trim()),
  );
  const [editingA3, setEditingA3] = useState(false);
  const [a3Provider, setA3Provider] = useState<A3SigningPreferences['defaultProvider']>(
    savedA3?.defaultProvider || 'token_usb_pkcs11',
  );
  const [a3TokenLabel, setA3TokenLabel] = useState(
    savedA3?.defaultTokenLabel || 'Token / Cartão A3',
  );
  const [a3SignerName, setA3SignerName] = useState(
    savedA3?.defaultSignerName || state.config.prest.contador || '',
  );
  const [a3SignerDoc, setA3SignerDoc] = useState(
    savedA3?.defaultSignerDoc || state.config.prest.cpf || '',
  );
  const [a3IssuerCn, setA3IssuerCn] = useState(savedA3?.defaultIssuerCn || '');
  const [a3ValidFrom, setA3ValidFrom] = useState(savedA3?.defaultValidFrom || '');
  const [a3ValidTo, setA3ValidTo] = useState(savedA3?.defaultValidTo || '');
  const [a3CompanyId, setA3CompanyId] = useState(savedA3?.companyId || '');
  const [a3ReplaceReason, setA3ReplaceReason] = useState('');

  useEffect(() => {
    setA3Provider(savedA3?.defaultProvider || 'token_usb_pkcs11');
    setA3TokenLabel(savedA3?.defaultTokenLabel || 'Token / Cartão A3');
    setA3SignerName(savedA3?.defaultSignerName || state.config.prest.contador || '');
    setA3SignerDoc(savedA3?.defaultSignerDoc || state.config.prest.cpf || '');
    setA3IssuerCn(savedA3?.defaultIssuerCn || '');
    setA3ValidFrom(savedA3?.defaultValidFrom || '');
    setA3ValidTo(savedA3?.defaultValidTo || '');
    setA3CompanyId(savedA3?.companyId || '');
  }, [savedA3, state.config.prest.contador, state.config.prest.cpf]);

  const refreshCertificates = useCallback(async (opts?: { notifyParent?: boolean }) => {
    const showInitialLoader = !hasLoadedCertsOnceRef.current;
    if (showInitialLoader) {
      setLoadingList(true);
    }
    try {
      const list = await listHostedA1Certificates();
      hasLoadedCertsOnceRef.current = true;
      setCerts(list);
      if (opts?.notifyParent !== false) {
        onCertificatesChangedRef.current?.(list);
      }
    } finally {
      if (showInitialLoader) {
        setLoadingList(false);
      }
    }
  }, []);

  const refreshLogs = useCallback(async () => {
    setLoadingLogs(true);
    try {
      const logs = await listCertificateUsageLogs({ limit: 80 });
      setUsageLogs(logs);
    } finally {
      setLoadingLogs(false);
    }
  }, []);

  useEffect(() => {
    void refreshCertificates({ notifyParent: false });
    void refreshLogs();
  }, [refreshCertificates, refreshLogs]);

  useEffect(() => {
    const onUpdated = () => {
      void refreshCertificates({ notifyParent: false });
      void refreshLogs();
    };
    window.addEventListener(CERTIFICATES_UPDATED_EVENT, onUpdated);
    return () => window.removeEventListener(CERTIFICATES_UPDATED_EVENT, onUpdated);
  }, [refreshCertificates, refreshLogs]);

  const a3Validity = useMemo(
    () =>
      validateA3Certificate(
        {
          signerName: savedA3?.defaultSignerName || a3SignerName,
          signerDoc: savedA3?.defaultSignerDoc || a3SignerDoc,
          tokenLabel: savedA3?.defaultTokenLabel || a3TokenLabel,
          provider: savedA3?.defaultProvider || a3Provider,
          validFromIso: savedA3?.defaultValidFrom || a3ValidFrom,
          validToIso: savedA3?.defaultValidTo || a3ValidTo,
        },
        new Date(),
        alertDays,
      ),
    [savedA3, a3SignerName, a3SignerDoc, a3TokenLabel, a3Provider, a3ValidFrom, a3ValidTo, alertDays],
  );

  const alertSummary = useMemo(
    () =>
      summarizeCertificateAlerts(
        certs,
        hasSavedA3
          ? {
              signerName: savedA3?.defaultSignerName,
              signerDoc: savedA3?.defaultSignerDoc,
              tokenLabel: savedA3?.defaultTokenLabel,
              provider: savedA3?.defaultProvider,
              validFromIso: savedA3?.defaultValidFrom,
              validToIso: savedA3?.defaultValidTo,
            }
          : null,
        new Date(),
        alertDays,
      ),
    [certs, hasSavedA3, savedA3, alertDays],
  );

  const totalConfiguredCount = certs.length + (hasSavedA3 ? 1 : 0);

  // Unified filtered rows (A1 + A3 together in a single compact relation)
  const normalizedQuery = searchQuery
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();

  const filteredA1Certs = useMemo(() => {
    if (!normalizedQuery) return certs;
    return certs.filter((cert) => {
      const hay = [
        cert.label,
        cert.subjectCn,
        cert.documentNumber || '',
        cert.companyName || '',
        cert.issuerCn,
        'a1',
        formatExpirationDateBr(cert.validToIso),
      ]
        .join(' ')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase();
      return hay.includes(normalizedQuery);
    });
  }, [certs, normalizedQuery]);

  const showA3Row = useMemo(() => {
    if (!hasSavedA3 || !savedA3) return false;
    if (!normalizedQuery) return true;
    const hay = [
      savedA3.defaultTokenLabel || 'Token / Cartão A3',
      savedA3.defaultSignerName || '',
      savedA3.defaultSignerDoc || '',
      savedA3.companyName || '',
      savedA3.defaultIssuerCn || A3_PROVIDER_LABELS[savedA3.defaultProvider],
      'a3',
      formatExpirationDateBr(savedA3.defaultValidTo),
    ]
      .join(' ')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase();
    return hay.includes(normalizedQuery);
  }, [hasSavedA3, savedA3, normalizedQuery]);

  const handleFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0] || null;
    setSelectedFile(file);
    setUploadError('');
    if (file && !certLabel.trim()) {
      setCertLabel(file.name.replace(/\.(pfx|p12)$/i, ''));
    }
  };

  const handleReplaceFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0] || null;
    setReplaceFile(file);
    setReplaceError('');
  };

  const openReplaceModal = (cert: HostedA1CertificateMeta) => {
    setShowAddA1Form(false);
    setEditingA3(false);
    setReplacingCert(cert);
    setReplaceFile(null);
    setReplaceLabel(cert.label);
    setReplacePassword('');
    setReplaceReason('Renovação / atualização de certificado');
    setReplaceCompanyId(cert.companyId || '');
    setReplaceError('');
    if (replaceFileInputRef.current) replaceFileInputRef.current.value = '';
  };

  const handleHostA1 = async (e: FormEvent) => {
    e.preventDefault();
    if (!canConfigure) {
      onNotify('Você não possui permissão para cadastrar certificados digitais.');
      return;
    }
    if (!selectedFile) {
      setUploadError('Selecione o arquivo do certificado A1 (.pfx ou .p12).');
      return;
    }
    if (!certPassword) {
      setUploadError('Informe a senha do certificado A1.');
      return;
    }
    setUploading(true);
    setUploadError('');
    try {
      const selectedCompany = activeClients.find((c) => c.id === certCompanyId);
      const hosted = await uploadHostedA1Certificate({
        file: selectedFile,
        password: certPassword,
        label: certLabel.trim() || undefined,
        companyId: selectedCompany?.id,
        companyName: selectedCompany?.nome,
        actorName: effectiveActorName,
        actorRole,
      });
      setSelectedFile(null);
      setCertLabel('');
      setCertPassword('');
      setCertCompanyId('');
      setShowAddA1Form(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
      await refreshCertificates();
      await refreshLogs();
      onUpdateState(
        (prev) => prev,
        `Cadastrou certificado digital A1 (${hosted.subjectCn}) · Validade ${formatExpirationDateBr(hosted.validToIso)}`,
      );
      onNotify(
        `Certificado A1 "${hosted.label}" salvo com criptografia permanente! Validade: ${formatExpirationDateBr(hosted.validToIso)}.`,
        true,
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Não foi possível validar o certificado A1.';
      setUploadError(msg);
      onNotify(msg);
    } finally {
      setUploading(false);
    }
  };

  const handleSubmitReplaceA1 = async (e: FormEvent) => {
    e.preventDefault();
    if (!replacingCert || !canConfigure) return;
    if (!replaceFile) {
      setReplaceError('Selecione o novo arquivo .pfx ou .p12.');
      return;
    }
    if (!replacePassword) {
      setReplaceError('Informe a senha do novo certificado A1.');
      return;
    }
    setReplacingBusy(true);
    setReplaceError('');
    try {
      const selectedCompany = activeClients.find((c) => c.id === replaceCompanyId);
      const updated = await replaceHostedA1Certificate({
        certId: replacingCert.id,
        file: replaceFile,
        password: replacePassword,
        label: replaceLabel.trim() || replacingCert.label,
        companyId: selectedCompany?.id || '',
        companyName: selectedCompany?.nome || '',
        reason: replaceReason.trim() || 'Renovação de certificado digital',
        actorName: effectiveActorName,
        actorRole,
      });
      setReplacingCert(null);
      setReplaceFile(null);
      setReplacePassword('');
      await refreshCertificates();
      await refreshLogs();
      onUpdateState(
        (prev) => prev,
        `Substituiu certificado digital A1 "${updated.label}" · Nova validade ${formatExpirationDateBr(updated.validToIso)}`,
      );
      onNotify(
        `Certificado "${updated.label}" substituído com sucesso e histórico preservado!`,
        true,
      );
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Não foi possível substituir o certificado A1.';
      setReplaceError(msg);
      onNotify(msg);
    } finally {
      setReplacingBusy(false);
    }
  };

  const handleGenerateDemoA1 = async () => {
    if (!canConfigure) {
      onNotify('Você não possui permissão para cadastrar certificados digitais.');
      return;
    }
    setGeneratingDemo(true);
    setUploadError('');
    try {
      const hosted = await createDemoHostedA1Certificate({
        holderName: state.config.prest.contador || state.config.prest.nome || 'CONTADOR RESPONSAVEL',
        documentDigits: (state.config.prest.cpf || '').replace(/\D/g, ''),
        label: `${state.config.prest.contador || 'Escritório'} — A1`,
        actorName: effectiveActorName,
        actorRole,
      });
      setShowAddA1Form(false);
      await refreshCertificates();
      await refreshLogs();
      onUpdateState(
        (prev) => prev,
        `Configurou certificado A1 de homologação (${hosted.subjectCn})`,
      );
      onNotify(
        `Certificado "${hosted.label}" salvo! Válido até ${formatExpirationDateBr(hosted.validToIso)}.`,
        true,
      );
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : 'Falha ao carregar certificado A1 de teste.',
      );
    } finally {
      setGeneratingDemo(false);
    }
  };

  const handleSetDefault = async (certId: string) => {
    if (!canConfigure) return;
    try {
      await setDefaultHostedA1Certificate(certId, {
        actorName: effectiveActorName,
        actorRole,
      });
      await refreshCertificates();
      await refreshLogs();
      onNotify('Certificado padrão para assinatura automática atualizado.', true);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Não foi possível definir o padrão.');
    }
  };

  const handleRemoveCert = async (cert: HostedA1CertificateMeta) => {
    if (!canConfigure) return;
    const confirmed = await confirmDelete({
      entityKind: 'certificado digital A1',
      entityName: cert.label,
      extraDetail:
        'O arquivo criptografado será removido do cofre e documentos futuros não poderão mais usar este certificado.',
    });
    if (!confirmed) return;
    try {
      await deleteHostedA1Certificate(cert.id, {
        actorName: effectiveActorName,
        actorRole,
      });
      await refreshCertificates();
      await refreshLogs();
      onUpdateState((prev) => prev, `Removeu certificado digital A1 (${cert.label})`);
      onNotify(`Certificado "${cert.label}" removido.`, true);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Erro ao remover certificado.');
    }
  };

  const handleSaveA3 = async (e: FormEvent) => {
    e.preventDefault();
    if (!canConfigure) {
      onNotify('Você não possui permissão para alterar certificados digitais.');
      return;
    }
    const nowIso = new Date().toISOString();
    const isReplacement = hasSavedA3;
    const selectedCompany = activeClients.find((c) => c.id === a3CompanyId);

    const prevHistory = Array.isArray(savedA3?.replacementHistory)
      ? savedA3.replacementHistory
      : [];
    const nextHistory: CertificateReplacementRecord[] = isReplacement
      ? [
          {
            id: `rep-a3-${uid()}`,
            replacedAtIso: nowIso,
            replacedBy: effectiveActorName,
            reason: a3ReplaceReason.trim() || 'Atualização de Token / Cartão A3',
            previousLabel: savedA3?.defaultTokenLabel || 'Token / Cartão A3',
            previousSubjectCn: savedA3?.defaultSignerName || 'Titular anterior',
            previousDocumentNumber: savedA3?.defaultSignerDoc,
            previousIssuerCn:
              savedA3?.defaultIssuerCn ||
              A3_PROVIDER_LABELS[savedA3?.defaultProvider || 'token_usb_pkcs11'],
            previousValidFromIso: savedA3?.defaultValidFrom,
            previousValidToIso: savedA3?.defaultValidTo,
          },
          ...prevHistory,
        ].slice(0, 20)
      : prevHistory;

    const prefs: A3SigningPreferences = {
      defaultProvider: a3Provider,
      defaultTokenLabel: a3TokenLabel.trim() || 'Token / Cartão A3',
      defaultSignerName: a3SignerName.trim() || undefined,
      defaultSignerDoc: a3SignerDoc.trim() || undefined,
      defaultIssuerCn: a3IssuerCn.trim() || undefined,
      defaultValidFrom: a3ValidFrom.trim() || undefined,
      defaultValidTo: a3ValidTo.trim() || undefined,
      companyId: selectedCompany?.id,
      companyName: selectedCompany?.nome,
      updatedAtIso: nowIso,
      updatedBy: effectiveActorName,
      defaultStampSize: savedA3?.defaultStampSize || 'padrao',
      savedPlacement: savedA3?.savedPlacement,
      savedPlacementUpdatedAtIso: savedA3?.savedPlacementUpdatedAtIso,
      replacementHistory: nextHistory,
    };

    onUpdateState(
      (prev) => ({
        ...prev,
        config: {
          ...prev.config,
          a3Preferences: prefs,
        },
      }),
      isReplacement
        ? `Substituiu configuração do certificado A3 (${prefs.defaultTokenLabel})`
        : `Cadastrou configuração do certificado A3 (${prefs.defaultTokenLabel})`,
    );

    await recordA3CertificateAuditLog({
      action: isReplacement ? 'substituicao' : 'cadastro',
      status: 'sucesso',
      certLabel: prefs.defaultTokenLabel || 'Token / Cartão A3',
      actorName: effectiveActorName,
      actorRole,
      companyId: selectedCompany?.id,
      companyName: selectedCompany?.nome,
      detail: isReplacement
        ? `A3 atualizado (${a3ReplaceReason.trim() || 'Renovação'}) · Validade ${formatExpirationDateBr(prefs.defaultValidTo)}`
        : `A3 cadastrado · Validade ${formatExpirationDateBr(prefs.defaultValidTo)}`,
    });
    await refreshLogs();
    setEditingA3(false);
    setA3ReplaceReason('');
    onNotify(
      prefs.defaultValidTo
        ? `Certificado A3 salvo! Validade monitorada: ${formatExpirationDateBr(prefs.defaultValidTo)}.`
        : 'Configuração do Certificado A3 salva.',
      true,
    );
  };

  const handleExportCertificatesPdf = () => {
    const a1ForReport = normalizedQuery ? filteredA1Certs : certs;
    const a3ForReport = showA3Row ? savedA3 : null;
    if (a1ForReport.length === 0 && !a3ForReport) {
      onNotify('Nenhum certificado encontrado para gerar a relação em PDF.');
      return;
    }
    try {
      const { blob, filename } = generateCertificatesRelationPdf({
        a1Certs: a1ForReport,
        a3Prefs: a3ForReport,
        provider: state.config.prest,
        alertDays,
        filterQuery: searchQuery.trim() || undefined,
      });
      if (onPreviewFile) {
        onPreviewFile(buildPdfPreviewTarget({ name: filename, blob }));
      } else {
        void triggerDownload(filename, blob);
      }
      onNotify(`Relação de certificados gerada em PDF (${filename}).`, true);
    } catch {
      onNotify('Não foi possível gerar o PDF da relação de certificados.');
    }
  };

  const a3Situation = getCertificateSituationCategory(a3Validity);
  const criticalCount = alertSummary.expiredCount + alertSummary.errorCount;

  return (
    <div
      data-testid="centralized-certificate-manager"
      className="rounded-2xl border border-[#DCE3EE] dark:border-[#1E324F] bg-white dark:bg-[#0F1E34] overflow-hidden"
    >
      {/* Unified Single-Row Toolbar: Sub-tabs, Search, Icon Status Summary, Configurable Days & Actions */}
      <div className="px-3.5 py-2 border-b border-[#E6ECF4] dark:border-[#1C304E] flex flex-wrap items-center justify-between gap-2">
        {/* Left: Switcher + Quick Filter */}
        <div className="flex items-center gap-2 min-w-0">
          <div className="inline-flex rounded-lg border border-[#DCE3EE] dark:border-[#223654] bg-[#F3F6FA] dark:bg-[#0A1526] p-0.5 shrink-0">
            <button
              type="button"
              data-testid="cert-tab-list"
              onClick={() => setInnerTab('certificados')}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-bold whitespace-nowrap transition cursor-pointer ${
                innerTab === 'certificados'
                  ? 'bg-[#0B1F40] dark:bg-[#D4A437] text-white dark:text-[#1A1305]'
                  : 'text-[#4B5A73] dark:text-[#A5B6CE] hover:text-[#0B1F40] dark:hover:text-white'
              }`}
            >
              <KeyRound className="h-3.5 w-3.5" />
              Certificados
              <span className="font-mono-num opacity-80">({totalConfiguredCount})</span>
            </button>
            <button
              type="button"
              data-testid="cert-tab-logs"
              onClick={() => {
                setInnerTab('logs');
                void refreshLogs();
              }}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-bold whitespace-nowrap transition cursor-pointer ${
                innerTab === 'logs'
                  ? 'bg-[#0B1F40] dark:bg-[#D4A437] text-white dark:text-[#1A1305]'
                  : 'text-[#4B5A73] dark:text-[#A5B6CE] hover:text-[#0B1F40] dark:hover:text-white'
              }`}
            >
              <ScrollText className="h-3.5 w-3.5" />
              Logs
              <span className="font-mono-num opacity-80">({usageLogs.length})</span>
            </button>
          </div>

          {innerTab === 'certificados' && totalConfiguredCount > 0 && (
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-[#64748B]" />
              <input
                type="text"
                aria-label="Filtrar certificados"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Buscar certificado ou AC..."
                className="w-36 xl:w-44 rounded-lg border border-[#DCE3EE] dark:border-[#223654] bg-[#F8FAFD] dark:bg-[#0B1729] pl-8 pr-2.5 py-1 text-xs text-[#0B1F40] dark:text-[#F1F3F8] placeholder:text-[#6B7C93]"
              />
            </div>
          )}
        </div>

        {/* Right: 3-Icon Validity Counters + Configurable Days + Quick Actions */}
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {/* Compact 3-Icon Status Strip (Green / Orange / Red) */}
          <div
            data-testid="cert-status-legend"
            className="inline-flex items-center gap-2 text-xs font-mono-num font-bold"
            aria-label="Resumo de validade dos certificados"
          >
            <span
              className="inline-flex items-center gap-1 text-[#16A34A] dark:text-[#4ADE80]"
              title="Certificados dentro da validade"
              data-testid="cert-count-valid"
            >
              <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
              {alertSummary.validCount}
            </span>
            <span
              className="inline-flex items-center gap-1 text-[#EA580C] dark:text-[#FB923C]"
              title={`Próximos ao vencimento (≤ ${alertDays} dias)`}
              data-testid="cert-count-expiring"
            >
              <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
              {alertSummary.expiringCount}
            </span>
            <span
              className="inline-flex items-center gap-1 text-[#DC2626] dark:text-[#F87171]"
              title="Certificados vencidos ou com erro"
              data-testid="cert-count-expired"
            >
              <AlertOctagon className="h-3.5 w-3.5" aria-hidden="true" />
              {criticalCount}
            </span>
          </div>

          <span className="h-4 w-px bg-[#DCE3EE] dark:bg-[#223654]" aria-hidden="true" />

          {/* Configurable Alert Threshold in Days */}
          <label className="inline-flex items-center gap-1 text-xs text-[#4B5A73] dark:text-[#A5B6CE] whitespace-nowrap">
            <AlertTriangle
              className="h-3.5 w-3.5 text-[#EA580C] dark:text-[#FB923C] shrink-0"
              aria-hidden="true"
            />
            <span className="font-semibold">Alerta</span>
            {canConfigure ? (
              <input
                type="number"
                min={1}
                max={365}
                step={1}
                aria-label="Dias para alerta de vencimento"
                data-testid="cert-alert-days-input"
                value={alertDaysDraft}
                onChange={(e) => {
                  const val = e.target.value;
                  setAlertDaysDraft(val);
                  const parsed = Number(val);
                  if (val.trim() !== '' && Number.isFinite(parsed) && parsed >= 1 && parsed <= 365) {
                    onUpdateState(
                      (prev) => ({
                        ...prev,
                        config: {
                          ...prev.config,
                          certificateAlertDays: Math.round(parsed),
                        },
                      }),
                      `Alterou alerta de vencimento de certificados para ${Math.round(parsed)} dias`,
                    );
                  }
                }}
                onBlur={() => commitAlertDays(alertDaysDraft)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.currentTarget.blur();
                  }
                }}
                className="w-13 rounded-lg border border-[#DCE3EE] dark:border-[#223654] bg-[#F8FAFD] dark:bg-[#0B1729] px-1 py-0.5 text-center font-mono-num text-xs font-bold text-[#0B1F40] dark:text-[#F1F3F8]"
              />
            ) : (
              <span className="font-mono-num font-bold text-[#0B1F40] dark:text-[#F1F3F8]">
                {alertDays}
              </span>
            )}
            <span>dias</span>
          </label>

          {innerTab === 'certificados' && (
            <>
              <span className="h-4 w-px bg-[#DCE3EE] dark:bg-[#223654]" aria-hidden="true" />
              <div className="flex items-center gap-1.5">
                {totalConfiguredCount > 0 && (
                  <button
                    type="button"
                    data-testid="export-certificates-pdf-btn"
                    onClick={handleExportCertificatesPdf}
                    title="Gerar relação de certificados em PDF"
                    aria-label="Gerar relação de certificados em PDF"
                    className="inline-flex items-center gap-1 rounded-lg border border-[#DCE3EE] dark:border-[#223654] bg-[#F8FAFD] dark:bg-[#0B1729] px-2.5 py-1 text-xs font-bold text-[#0B1F40] dark:text-[#DCE6F5] whitespace-nowrap hover:border-[#D4A437] transition cursor-pointer"
                  >
                    <FileText className="h-3.5 w-3.5 text-[#B03A2E] dark:text-[#F87171]" />
                    Relação PDF
                  </button>
                )}
                {canConfigure && (
                  <>
                    <button
                      type="button"
                      data-testid="toggle-add-a1-btn"
                      onClick={() => {
                        setReplacingCert(null);
                        setEditingA3(false);
                        setShowAddA1Form((v) => !v);
                      }}
                      className="inline-flex items-center gap-1 rounded-lg bg-[#0B1F40] dark:bg-[#D4A437] text-white dark:text-[#1A1305] px-2.5 py-1 text-xs font-bold whitespace-nowrap hover:brightness-110 transition cursor-pointer"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      {showAddA1Form ? 'Fechar A1' : 'Novo A1'}
                    </button>
                    <button
                      type="button"
                      data-testid="replace-a3-btn"
                      onClick={() => {
                        setShowAddA1Form(false);
                        setReplacingCert(null);
                        setEditingA3((v) => !v);
                      }}
                      className="inline-flex items-center gap-1 rounded-lg border border-[#DCE3EE] dark:border-[#223654] bg-[#F8FAFD] dark:bg-[#0B1729] px-2.5 py-1 text-xs font-bold text-[#0B1F40] dark:text-[#DCE6F5] whitespace-nowrap hover:border-[#D4A437] transition cursor-pointer"
                    >
                      <Usb className="h-3.5 w-3.5 text-[#8C6A12] dark:text-[#ECC662]" />
                      {editingA3 ? 'Fechar A3' : hasSavedA3 ? 'A3' : 'Token A3'}
                    </button>
                    <button
                      type="button"
                      data-testid="generate-demo-a1-btn"
                      onClick={() => void handleGenerateDemoA1()}
                      disabled={generatingDemo}
                      title="Carregar certificado A1 de homologação para testes"
                      className="inline-flex items-center gap-1 rounded-lg border border-[#D4A437]/45 bg-[#FDF9EC] dark:bg-[#231E12] px-2 py-1 text-xs font-bold text-[#8C6A12] dark:text-[#ECC662] whitespace-nowrap hover:brightness-95 transition cursor-pointer disabled:opacity-60"
                    >
                      <Sparkles className="h-3.5 w-3.5" />
                      {generatingDemo ? '...' : 'Teste'}
                    </button>
                  </>
                )}
              </div>
            </>
          )}
        </div>
      </div>

      {!canConfigure && (
        <div className="px-4 py-2 border-b border-[#E6ECF4] dark:border-[#1C304E] bg-[#F8FAFD] dark:bg-[#0B1729] flex items-center gap-2 text-xs text-[#4B5A73] dark:text-[#A5B6CE]">
          <Lock className="h-3.5 w-3.5 text-[#8C6A12] dark:text-[#ECC662] shrink-0" />
          <span>
            Visualização somente leitura. Alterações em certificados são restritas ao Auditor Master / Administração.
          </span>
        </div>
      )}

      {innerTab === 'logs' ? (
        /* COMPACT USAGE & AUDIT LOGS TABLE */
        <div data-testid="certificate-usage-logs-panel" className="p-4 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-bold text-[#4B5A73] dark:text-[#A5B6CE]">
              Registro rastreável de cadastros, substituições, assinaturas A1 e preparos A3
            </span>
            <button
              type="button"
              onClick={() => void refreshLogs()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#DCE3EE] dark:border-[#223654] bg-[#F8FAFD] dark:bg-[#0B1729] px-2.5 py-1 text-xs font-bold text-[#0B1F40] dark:text-[#DCE6F5] hover:border-[#D4A437] cursor-pointer"
            >
              <RefreshCw className={`h-3 w-3 ${loadingLogs ? 'animate-spin' : ''}`} />
              Atualizar
            </button>
          </div>

          {loadingLogs ? (
            <div className="py-6 text-center text-xs text-[#4B5A73] dark:text-[#9AB0CC]">
              Carregando logs de auditoria...
            </div>
          ) : usageLogs.length === 0 ? (
            <div className="rounded-xl border border-dashed border-[#CBD4E1] dark:border-[#2B3D5E] bg-[#F8FAFD] dark:bg-[#0B1729] py-6 text-center text-xs text-[#4B5A73] dark:text-[#9AB0CC]">
              Nenhuma movimentação registrada ainda.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-[#E6ECF4] dark:border-[#1C304E] text-left text-[11px] font-semibold text-[#5A6A85] dark:text-[#8DA2C0]">
                    <th className="py-2 pr-3 whitespace-nowrap">Data / Hora</th>
                    <th className="py-2 pr-3 whitespace-nowrap">Operação</th>
                    <th className="py-2 pr-3 whitespace-nowrap">Certificado</th>
                    <th className="py-2 pr-3 whitespace-nowrap">Usuário</th>
                    <th className="py-2 pr-3 whitespace-nowrap">Empresa / Documento</th>
                    <th className="py-2 text-right whitespace-nowrap">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EDF1F7] dark:divide-[#1A2D49]">
                  {usageLogs.map((log) => (
                    <tr
                      key={log.id}
                      className="hover:bg-[#F8FAFD] dark:hover:bg-[#132540]/60 transition-colors"
                    >
                      <td className="py-2 pr-3 font-mono-num tabular-nums text-[#4B5A73] dark:text-[#B3BFD3] whitespace-nowrap">
                        {formatDateTimeBr(log.timestampIso)}
                      </td>
                      <td className="py-2 pr-3 font-bold text-[#0B1F40] dark:text-[#F1F3F8] whitespace-nowrap">
                        {ACTION_LABELS[log.action] || log.action}
                      </td>
                      <td
                        className="py-2 pr-3 text-[#0B1F40] dark:text-[#E2EBF8] max-w-[260px] truncate"
                        title={`${log.certLabel} (${log.certType.toUpperCase()})${log.detail ? ` — ${log.detail}` : ''}`}
                      >
                        <span className="font-semibold">{log.certLabel}</span>
                        <span className="text-[11px] text-[#5A6A85] dark:text-[#8DA2C0]">
                          {' '}
                          · {log.certType.toUpperCase()}
                        </span>
                      </td>
                      <td className="py-2 pr-3 text-[#4B5A73] dark:text-[#B3BFD3] whitespace-nowrap">
                        {log.actorName}
                      </td>
                      <td
                        className="py-2 pr-3 text-[#4B5A73] dark:text-[#B3BFD3] max-w-[240px] truncate"
                        title={[log.companyName, log.documentName, log.protocol].filter(Boolean).join(' · ')}
                      >
                        {log.companyName || 'Escritório'}
                        {log.documentName ? ` · ${log.documentName}` : ''}
                      </td>
                      <td className="py-2 text-right whitespace-nowrap font-bold">
                        <span
                          className={
                            log.status === 'sucesso'
                              ? 'text-[#16A34A] dark:text-[#4ADE80]'
                              : log.status === 'bloqueado'
                                ? 'text-[#EA580C] dark:text-[#FB923C]'
                                : 'text-[#DC2626] dark:text-[#F87171]'
                          }
                        >
                          {log.status === 'sucesso'
                            ? 'Sucesso'
                            : log.status === 'bloqueado'
                              ? 'Bloqueado'
                              : 'Erro'}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      ) : (
        /* UNIFIED SINGLE-LINE CERTIFICATES TABLE (A1 + A3) */
        <div>
          {loadingList ? (
            <div className="px-4 py-6 text-center text-xs text-[#4B5A73] dark:text-[#B3BFD3]">
              Consultando cofre criptografado...
            </div>
          ) : totalConfiguredCount === 0 ? (
            <div className="px-4 py-8 text-center space-y-2.5">
              <p className="text-xs text-[#4B5A73] dark:text-[#A5B6CE]">
                Nenhum certificado digital cadastrado. Importe um arquivo <strong>A1 (.pfx/.p12)</strong> uma única vez ou cadastre seu <strong>Token A3</strong>.
              </p>
              {canConfigure && (
                <div className="flex flex-wrap items-center justify-center gap-2">
                  <button
                    type="button"
                    onClick={() => setShowAddA1Form(true)}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#0B1F40] dark:bg-[#D4A437] text-white dark:text-[#1A1305] px-3 py-1.5 text-xs font-bold cursor-pointer"
                  >
                    <Upload className="h-3.5 w-3.5" />
                    Cadastrar Certificado A1
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditingA3(true)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[#DCE3EE] dark:border-[#223654] px-3 py-1.5 text-xs font-bold text-[#0B1F40] dark:text-[#DCE6F5] cursor-pointer"
                  >
                    <Usb className="h-3.5 w-3.5 text-[#8C6A12] dark:text-[#ECC662]" />
                    Configurar Token A3
                  </button>
                </div>
              )}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table
                data-testid="certificates-compact-table"
                className="w-full text-xs border-collapse"
              >
                <thead>
                  <tr className="border-b border-[#E6ECF4] dark:border-[#1C304E] bg-[#F8FAFD] dark:bg-[#0B1729] text-left text-[11px] font-semibold text-[#5A6A85] dark:text-[#8DA2C0]">
                    <th className="py-2 pl-4 pr-2 w-10 text-center whitespace-nowrap" title="Alerta de vencimento">
                      Status
                    </th>
                    <th className="py-2 px-2.5 whitespace-nowrap">Certificado / Titular</th>
                    <th className="py-2 px-2.5 w-14 whitespace-nowrap">Tipo</th>
                    <th className="py-2 px-2.5 whitespace-nowrap">Emissor (AC)</th>
                    <th className="py-2 px-2.5 whitespace-nowrap">Emissão</th>
                    <th className="py-2 px-2.5 whitespace-nowrap">Validade</th>
                    <th className="py-2 pl-2.5 pr-4 text-right whitespace-nowrap">Ações</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EDF1F7] dark:divide-[#1A2D49]">
                  {filteredA1Certs.map((cert) => {
                    const validity = validateA1Certificate(cert, new Date(), alertDays);
                    const situation = getCertificateSituationCategory(validity);
                    const history = cert.replacementHistory || [];
                    const isHistoryOpen = expandedHistoryId === cert.id;
                    const holderSecondary = resolveDistinctSecondaryInfo(
                      cert.label,
                      cert.companyName,
                      cert.subjectCn,
                      cert.documentNumber,
                    );
                    const daysHint = formatCompactDaysSuffix(situation, validity.daysRemaining);

                    return (
                      <Fragment key={cert.id}>
                        <tr
                          data-testid="hosted-a1-card"
                          data-cert-row-id={cert.id}
                          className="h-11 hover:bg-[#F7FAFE] dark:hover:bg-[#142642]/75 transition-colors"
                        >
                          {/* 1. Semantic Expiration Alert Icon ONLY (Green / Orange / Red) */}
                          <td className="py-2 pl-4 pr-2 text-center align-middle whitespace-nowrap">
                            <CertificateStatusIcon report={validity} alertDays={alertDays} />
                          </td>

                          {/* 2. Certificate Name & Holder (single line with truncation + full tooltip) */}
                          <td className="py-2 px-2.5 align-middle max-w-[340px]">
                            <div
                              className="flex items-center gap-1.5 min-w-0 whitespace-nowrap overflow-hidden"
                              title={`${cert.label} — ${cert.subjectCn}${cert.documentNumber ? ` (${cert.documentNumber})` : ''}${cert.companyName ? ` · ${cert.companyName}` : ''}`}
                            >
                              {cert.isDefault && (
                                <Star
                                  className="h-3.5 w-3.5 text-[#D4A437] fill-[#D4A437] shrink-0"
                                  aria-label="Certificado padrão automático"
                                />
                              )}
                              <span className="font-bold text-[#0B1F40] dark:text-[#F1F3F8] truncate">
                                {cert.label}
                              </span>
                              {holderSecondary && holderSecondary !== cert.label && (
                                <>
                                  <span className="text-[#94A3B8] shrink-0" aria-hidden="true">
                                    ·
                                  </span>
                                  <span className="text-[#5A6A85] dark:text-[#94A8C7] truncate">
                                    {holderSecondary}
                                  </span>
                                </>
                              )}
                            </div>
                          </td>

                          {/* 3. Type (A1) */}
                          <td
                            className="py-2 px-2.5 align-middle whitespace-nowrap font-mono-num font-bold text-[#0B1F40] dark:text-[#DCE6F5]"
                            title="Certificado A1 (.pfx/.p12) · Cofre criptografado AES-256-GCM · Assinatura automática"
                          >
                            A1
                          </td>

                          {/* 4. Certificate Authority */}
                          <td
                            className="py-2 px-2.5 align-middle max-w-[200px] truncate text-[#4B5A73] dark:text-[#A5B6CE] whitespace-nowrap"
                            title={cert.issuerCn}
                          >
                            {cert.issuerCn}
                          </td>

                          {/* 5. Issue Date */}
                          <td
                            data-testid="cert-emission-date"
                            className="py-2 px-2.5 align-middle whitespace-nowrap font-mono-num tabular-nums text-[#5A6A85] dark:text-[#94A8C7]"
                          >
                            {formatCertificateDateBr(cert.validFromIso)}
                          </td>

                          {/* 6. Expiration Date + compact days hint */}
                          <td
                            data-testid="cert-expiration-date"
                            className="py-2 px-2.5 align-middle whitespace-nowrap font-mono-num tabular-nums"
                          >
                            <span className={`font-bold ${getValidityDateToneClass(situation)}`}>
                              {formatExpirationDateBr(cert.validToIso)}
                            </span>
                            {daysHint && (
                              <span className="ml-1.5 text-[11px] font-semibold text-[#64748B] dark:text-[#8DA2C0]">
                                ({daysHint})
                              </span>
                            )}
                          </td>

                          {/* 7. Compact Single-Line Actions */}
                          <td className="py-2 pl-2.5 pr-4 align-middle text-right whitespace-nowrap">
                            <div className="inline-flex items-center justify-end gap-1">
                              {canConfigure && !cert.isDefault && (
                                <button
                                  type="button"
                                  title="Definir como padrão automático"
                                  aria-label={`Definir ${cert.label} como padrão`}
                                  onClick={() => void handleSetDefault(cert.id)}
                                  className="h-7 w-7 inline-flex items-center justify-center rounded-lg border border-[#DCE3EE] dark:border-[#223654] text-[#64748B] dark:text-[#94A8C7] hover:text-[#B48312] hover:border-[#D4A437] transition cursor-pointer"
                                >
                                  <Star className="h-3.5 w-3.5" />
                                </button>
                              )}
                              {canConfigure && (
                                <button
                                  type="button"
                                  data-testid={`replace-a1-btn-${cert.id}`}
                                  title="Substituir / renovar certificado A1"
                                  aria-label={`Substituir ${cert.label}`}
                                  onClick={() => openReplaceModal(cert)}
                                  className="h-7 inline-flex items-center gap-1 rounded-lg border border-[#DCE3EE] dark:border-[#223654] bg-white dark:bg-[#132540] px-2 text-[11px] font-bold text-[#0B1F40] dark:text-[#E2EBF8] hover:border-[#D4A437] transition cursor-pointer"
                                >
                                  <RefreshCw className="h-3 w-3 text-[#8C6A12] dark:text-[#ECC662]" />
                                  <span>Substituir</span>
                                </button>
                              )}
                              {history.length > 0 && (
                                <button
                                  type="button"
                                  title={`Ver histórico de substituições (${history.length})`}
                                  aria-label={`Histórico de ${cert.label}`}
                                  onClick={() =>
                                    setExpandedHistoryId(isHistoryOpen ? null : cert.id)
                                  }
                                  className="h-7 inline-flex items-center gap-1 rounded-lg border border-[#DCE3EE] dark:border-[#223654] px-2 text-[11px] font-bold text-[#4B5A73] dark:text-[#B3BFD3] hover:text-[#0B1F40] dark:hover:text-white transition cursor-pointer"
                                >
                                  <History className="h-3 w-3" />
                                  <span className="font-mono-num">{history.length}</span>
                                </button>
                              )}
                              {canConfigure && (
                                <button
                                  type="button"
                                  title="Remover certificado A1"
                                  aria-label={`Remover certificado ${cert.label}`}
                                  onClick={() => void handleRemoveCert(cert)}
                                  className="h-7 w-7 inline-flex items-center justify-center rounded-lg border border-[#E6C7C4] dark:border-[#4F2323] text-[#B03A2E] dark:text-[#F07B6E] hover:bg-[#FEF2F2] dark:hover:bg-[#2B1216] transition cursor-pointer"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>

                        {/* Expandable Replacement History Row */}
                        {isHistoryOpen && history.length > 0 && (
                          <tr className="bg-[#F8FAFD] dark:bg-[#0B1729]">
                            <td colSpan={7} className="px-6 py-2.5">
                              <div className="space-y-1.5">
                                <div className="text-[11px] font-bold text-[#5A6A85] dark:text-[#8DA2C0]">
                                  Histórico de Substituições ({history.length})
                                </div>
                                {history.map((item) => (
                                  <div
                                    key={item.id}
                                    className="flex flex-wrap items-center justify-between gap-2 text-[11px] border-t border-[#E6ECF4] dark:border-[#1C304E] pt-1.5"
                                  >
                                    <span className="text-[#0B1F40] dark:text-[#DCE6F5]">
                                      <strong>{item.previousSubjectCn}</strong> · {item.previousIssuerCn} · Vigência{' '}
                                      <span className="font-mono-num">
                                        {formatCertificateDateBr(item.previousValidFromIso)}–
                                        {formatExpirationDateBr(item.previousValidToIso)}
                                      </span>
                                      {item.reason ? ` · ${item.reason}` : ''}
                                    </span>
                                    <span className="font-mono-num text-[#5A6A85] dark:text-[#8DA2C0] whitespace-nowrap">
                                      {formatDateTimeBr(item.replacedAtIso)} · {item.replacedBy}
                                    </span>
                                  </div>
                                ))}
                              </div>
                            </td>
                          </tr>
                        )}
                      </Fragment>
                    );
                  })}

                  {/* Configured A3 Row (in the same unified single-line table) */}
                  {showA3Row && savedA3 && (
                    <Fragment>
                      <tr
                        data-testid="a3-configured-card"
                        className="h-11 hover:bg-[#F7FAFE] dark:hover:bg-[#142642]/75 transition-colors"
                      >
                        <td className="py-2 pl-4 pr-2 text-center align-middle whitespace-nowrap">
                          <CertificateStatusIcon report={a3Validity} alertDays={alertDays} />
                        </td>
                        <td className="py-2 px-2.5 align-middle max-w-[340px]">
                          <div
                            className="flex items-center gap-1.5 min-w-0 whitespace-nowrap overflow-hidden"
                            title={`${savedA3.defaultTokenLabel || 'Token / Cartão A3'} — ${savedA3.defaultSignerName || 'Titular A3'}${savedA3.defaultSignerDoc ? ` (${savedA3.defaultSignerDoc})` : ''} · Autenticação no dispositivo físico a cada assinatura`}
                          >
                            <span className="font-bold text-[#0B1F40] dark:text-[#F1F3F8] truncate">
                              {savedA3.defaultTokenLabel || 'Token / Cartão A3'}
                            </span>
                            {savedA3.defaultSignerName && (
                              <>
                                <span className="text-[#94A3B8] shrink-0" aria-hidden="true">
                                  ·
                                </span>
                                <span className="text-[#5A6A85] dark:text-[#94A8C7] truncate">
                                  {savedA3.defaultSignerName}
                                  {savedA3.defaultSignerDoc ? ` (${savedA3.defaultSignerDoc})` : ''}
                                </span>
                              </>
                            )}
                          </div>
                        </td>
                        <td
                          className="py-2 px-2.5 align-middle whitespace-nowrap font-mono-num font-bold text-[#8C6A12] dark:text-[#ECC662]"
                          title="Certificado A3 · Chave privada no token/cartão físico · Exige autenticação por uso"
                        >
                          A3
                        </td>
                        <td
                          className="py-2 px-2.5 align-middle max-w-[200px] truncate text-[#4B5A73] dark:text-[#A5B6CE] whitespace-nowrap"
                          title={savedA3.defaultIssuerCn || A3_PROVIDER_LABELS[savedA3.defaultProvider]}
                        >
                          {savedA3.defaultIssuerCn || A3_PROVIDER_LABELS[savedA3.defaultProvider]}
                        </td>
                        <td className="py-2 px-2.5 align-middle whitespace-nowrap font-mono-num tabular-nums text-[#5A6A85] dark:text-[#94A8C7]">
                          {formatCertificateDateBr(savedA3.defaultValidFrom)}
                        </td>
                        <td
                          data-testid="a3-expiration-summary"
                          className="py-2 px-2.5 align-middle whitespace-nowrap font-mono-num tabular-nums"
                        >
                          <span className={`font-bold ${getValidityDateToneClass(a3Situation)}`}>
                            {formatExpirationDateBr(savedA3.defaultValidTo)}
                          </span>
                          {formatCompactDaysSuffix(a3Situation, a3Validity.daysRemaining) && (
                            <span className="ml-1.5 text-[11px] font-semibold text-[#64748B] dark:text-[#8DA2C0]">
                              ({formatCompactDaysSuffix(a3Situation, a3Validity.daysRemaining)})
                            </span>
                          )}
                        </td>
                        <td className="py-2 pl-2.5 pr-4 align-middle text-right whitespace-nowrap">
                          <div className="inline-flex items-center justify-end gap-1">
                            {canConfigure && (
                              <button
                                type="button"
                                title="Atualizar / substituir dados do Token A3"
                                aria-label="Atualizar certificado A3"
                                onClick={() => {
                                  setShowAddA1Form(false);
                                  setReplacingCert(null);
                                  setEditingA3((v) => !v);
                                }}
                                className="h-7 inline-flex items-center gap-1 rounded-lg border border-[#DCE3EE] dark:border-[#223654] bg-white dark:bg-[#132540] px-2 text-[11px] font-bold text-[#0B1F40] dark:text-[#E2EBF8] hover:border-[#D4A437] transition cursor-pointer"
                              >
                                <RefreshCw className="h-3 w-3 text-[#8C6A12] dark:text-[#ECC662]" />
                                <span>Atualizar</span>
                              </button>
                            )}
                            {(savedA3.replacementHistory?.length || 0) > 0 && (
                              <button
                                type="button"
                                title="Ver histórico de atualizações do A3"
                                onClick={() =>
                                  setExpandedHistoryId(
                                    expandedHistoryId === 'token-a3' ? null : 'token-a3',
                                  )
                                }
                                className="h-7 inline-flex items-center gap-1 rounded-lg border border-[#DCE3EE] dark:border-[#223654] px-2 text-[11px] font-bold text-[#4B5A73] dark:text-[#B3BFD3] cursor-pointer"
                              >
                                <History className="h-3 w-3" />
                                <span className="font-mono-num">
                                  {savedA3.replacementHistory?.length}
                                </span>
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>

                      {expandedHistoryId === 'token-a3' &&
                        savedA3.replacementHistory &&
                        savedA3.replacementHistory.length > 0 && (
                          <tr className="bg-[#F8FAFD] dark:bg-[#0B1729]">
                            <td colSpan={7} className="px-6 py-2.5">
                              <div className="space-y-1.5">
                                <div className="text-[11px] font-bold text-[#5A6A85] dark:text-[#8DA2C0]">
                                  Histórico de Substituições A3 ({savedA3.replacementHistory.length})
                                </div>
                                {savedA3.replacementHistory.map((item) => (
                                  <div
                                    key={item.id}
                                    className="flex flex-wrap items-center justify-between gap-2 text-[11px] border-t border-[#E6ECF4] dark:border-[#1C304E] pt-1.5"
                                  >
                                    <span className="text-[#0B1F40] dark:text-[#DCE6F5]">
                                      <strong>{item.previousLabel}</strong> · {item.previousSubjectCn} · AC{' '}
                                      {item.previousIssuerCn} · Validade{' '}
                                      <span className="font-mono-num">
                                        {formatExpirationDateBr(item.previousValidToIso)}
                                      </span>
                                    </span>
                                    <span className="font-mono-num text-[#5A6A85] dark:text-[#8DA2C0] whitespace-nowrap">
                                      {formatDateTimeBr(item.replacedAtIso)} · {item.replacedBy}
                                    </span>
                                  </div>
                                ))}
                              </div>
                            </td>
                          </tr>
                        )}
                    </Fragment>
                  )}

                  {filteredA1Certs.length === 0 && !showA3Row && (
                    <tr>
                      <td
                        colSpan={7}
                        className="px-4 py-6 text-center text-xs text-[#5A6A85] dark:text-[#94A8C7]"
                      >
                        Nenhum certificado encontrado para "{searchQuery}".
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          )}

          {/* Compact Collapsible Drawer 1: Replace A1 */}
          {replacingCert && canConfigure && (
            <form
              onSubmit={handleSubmitReplaceA1}
              data-testid="replace-a1-form"
              className="border-t border-[#E6ECF4] dark:border-[#1C304E] bg-[#FDF9EC]/70 dark:bg-[#1A160B] px-4 py-3.5 space-y-3"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-extrabold text-[#0B1F40] dark:text-[#F1F3F8]">
                  Substituir Certificado A1: {replacingCert.label}
                </span>
                <button
                  type="button"
                  onClick={() => setReplacingCert(null)}
                  aria-label="Fechar substituição"
                  className="rounded-lg p-1 text-[#4B5A73] hover:text-[#0B1F40] dark:text-[#B3BFD3] cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                <label className="block text-[11px] font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
                  Novo arquivo (.pfx / .p12) *
                  <input
                    ref={replaceFileInputRef}
                    type="file"
                    accept=".pfx,.p12,application/x-pkcs12"
                    onChange={handleReplaceFileChange}
                    className="mt-1 block w-full rounded-lg border border-[#DCE3EE] dark:border-[#223654] bg-white dark:bg-[#0F1E34] px-2 py-1 text-xs font-normal file:mr-2 file:rounded file:border-0 file:bg-[#0B1F40] file:px-2 file:py-0.5 file:text-[11px] file:font-bold file:text-white cursor-pointer"
                  />
                </label>
                <label className="block text-[11px] font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
                  Senha do novo certificado *
                  <input
                    type="password"
                    value={replacePassword}
                    onChange={(e) => setReplacePassword(e.target.value)}
                    placeholder="Informada apenas uma vez"
                    autoComplete="new-password"
                    className="mt-1 w-full rounded-lg border border-[#DCE3EE] dark:border-[#223654] bg-white dark:bg-[#0F1E34] px-2.5 py-1.5 text-xs font-normal text-[#0B1F40] dark:text-[#F1F3F8]"
                  />
                </label>
                <label className="block text-[11px] font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
                  Identificação
                  <input
                    type="text"
                    value={replaceLabel}
                    onChange={(e) => setReplaceLabel(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-[#DCE3EE] dark:border-[#223654] bg-white dark:bg-[#0F1E34] px-2.5 py-1.5 text-xs font-normal text-[#0B1F40] dark:text-[#F1F3F8]"
                  />
                </label>
                <label className="block text-[11px] font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
                  Motivo da substituição
                  <input
                    type="text"
                    value={replaceReason}
                    onChange={(e) => setReplaceReason(e.target.value)}
                    placeholder="Ex.: Renovação anual"
                    className="mt-1 w-full rounded-lg border border-[#DCE3EE] dark:border-[#223654] bg-white dark:bg-[#0F1E34] px-2.5 py-1.5 text-xs font-normal text-[#0B1F40] dark:text-[#F1F3F8]"
                  />
                </label>
              </div>
              {replaceError && (
                <div role="alert" className="text-xs font-bold text-[#DC2626] dark:text-[#F87171]">
                  {replaceError}
                </div>
              )}
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setReplacingCert(null)}
                  className="rounded-lg border border-[#DCE3EE] dark:border-[#223654] px-3 py-1.5 text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3] cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={replacingBusy}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#0B1F40] dark:bg-[#D4A437] text-white dark:text-[#1A1305] px-3.5 py-1.5 text-xs font-bold hover:brightness-110 transition cursor-pointer disabled:opacity-60"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${replacingBusy ? 'animate-spin' : ''}`} />
                  {replacingBusy ? 'Substituindo...' : 'Confirmar Substituição'}
                </button>
              </div>
            </form>
          )}

          {/* Compact Collapsible Drawer 2: Add New A1 */}
          {canConfigure && showAddA1Form && (
            <form
              onSubmit={handleHostA1}
              data-testid="add-a1-form"
              className="border-t border-[#E6ECF4] dark:border-[#1C304E] bg-[#F8FAFD] dark:bg-[#0B1729] px-4 py-3.5 space-y-3"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-extrabold text-[#0B1F40] dark:text-[#F1F3F8]">
                  Cadastrar Certificado Digital A1 (.pfx / .p12) — Criptografia AES-256-GCM
                </span>
                <button
                  type="button"
                  onClick={() => setShowAddA1Form(false)}
                  aria-label="Fechar cadastro A1"
                  className="rounded-lg p-1 text-[#4B5A73] hover:text-[#0B1F40] dark:text-[#B3BFD3] cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                <label className="block text-[11px] font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
                  Arquivo (.pfx / .p12) *
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".pfx,.p12,application/x-pkcs12"
                    onChange={handleFileChange}
                    className="mt-1 block w-full rounded-lg border border-[#DCE3EE] dark:border-[#223654] bg-white dark:bg-[#0F1E34] px-2 py-1 text-xs font-normal file:mr-2 file:rounded file:border-0 file:bg-[#0B1F40] file:px-2 file:py-0.5 file:text-[11px] file:font-bold file:text-white cursor-pointer"
                  />
                </label>
                <label className="block text-[11px] font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
                  Senha do certificado *
                  <input
                    type="password"
                    value={certPassword}
                    onChange={(e) => setCertPassword(e.target.value)}
                    placeholder="Salva criptografada"
                    autoComplete="new-password"
                    className="mt-1 w-full rounded-lg border border-[#DCE3EE] dark:border-[#223654] bg-white dark:bg-[#0F1E34] px-2.5 py-1.5 text-xs font-normal text-[#0B1F40] dark:text-[#F1F3F8]"
                  />
                </label>
                <label className="block text-[11px] font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
                  Identificação
                  <input
                    type="text"
                    value={certLabel}
                    onChange={(e) => setCertLabel(e.target.value)}
                    placeholder="Ex.: e-CNPJ Escritório"
                    className="mt-1 w-full rounded-lg border border-[#DCE3EE] dark:border-[#223654] bg-white dark:bg-[#0F1E34] px-2.5 py-1.5 text-xs font-normal text-[#0B1F40] dark:text-[#F1F3F8]"
                  />
                </label>
                <label className="block text-[11px] font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
                  Empresa vinculada
                  <select
                    value={certCompanyId}
                    onChange={(e) => setCertCompanyId(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-[#DCE3EE] dark:border-[#223654] bg-white dark:bg-[#0F1E34] px-2.5 py-1.5 text-xs font-normal text-[#0B1F40] dark:text-[#F1F3F8]"
                  >
                    <option value="">Escritório / Uso Geral</option>
                    {activeClients.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.nome}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              {uploadError && (
                <div role="alert" className="text-xs font-bold text-[#DC2626] dark:text-[#F87171]">
                  {uploadError}
                </div>
              )}
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowAddA1Form(false)}
                  className="rounded-lg border border-[#DCE3EE] dark:border-[#223654] px-3 py-1.5 text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3] cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={uploading}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#0B1F40] dark:bg-[#D4A437] text-white dark:text-[#1A1305] px-3.5 py-1.5 text-xs font-bold hover:brightness-110 transition cursor-pointer disabled:opacity-60"
                >
                  <Upload className="h-3.5 w-3.5" />
                  {uploading ? 'Validando...' : 'Salvar Certificado A1'}
                </button>
              </div>
            </form>
          )}

          {/* Compact Collapsible Drawer 3: Configure / Replace Token A3 */}
          {canConfigure && editingA3 && (
            <form
              onSubmit={(e) => void handleSaveA3(e)}
              data-testid="a3-config-form"
              className="border-t border-[#E6ECF4] dark:border-[#1C304E] bg-[#F8FAFD] dark:bg-[#0B1729] px-4 py-3.5 space-y-3"
            >
              <div className="flex items-center justify-between gap-2">
                <div>
                  <span className="text-xs font-extrabold text-[#0B1F40] dark:text-[#F1F3F8]">
                    {hasSavedA3 ? 'Atualizar Certificado Digital A3' : 'Configurar Certificado Digital A3 (Token / Cartão / Nuvem)'}
                  </span>
                  <span className="ml-2 text-[11px] text-[#5A6A85] dark:text-[#8DA2C0]">
                    Chave privada permanece no dispositivo físico com autenticação a cada assinatura.
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setEditingA3(false)}
                  aria-label="Fechar configuração A3"
                  className="rounded-lg p-1 text-[#4B5A73] hover:text-[#0B1F40] dark:text-[#B3BFD3] cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div
                className={`grid grid-cols-1 ${compact ? 'sm:grid-cols-2' : 'sm:grid-cols-2 lg:grid-cols-4'} gap-2.5`}
              >
                <label className="block text-[11px] font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
                  Modo / Dispositivo A3
                  <select
                    value={a3Provider}
                    onChange={(e) =>
                      setA3Provider(e.target.value as A3SigningPreferences['defaultProvider'])
                    }
                    className="mt-1 w-full rounded-lg border border-[#DCE3EE] dark:border-[#223654] bg-white dark:bg-[#0F1E34] px-2.5 py-1.5 text-xs font-normal text-[#0B1F40] dark:text-[#F1F3F8]"
                  >
                    <option value="token_usb_pkcs11">Token USB / Smartcard (PKCS#11)</option>
                    <option value="assinador_serpro">Assinador Serpro Desktop</option>
                    <option value="gov_br_externo">Assinador Gov.br / Nuvem A3</option>
                  </select>
                </label>
                <label className="block text-[11px] font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
                  Identificação do Dispositivo
                  <input
                    type="text"
                    value={a3TokenLabel}
                    onChange={(e) => setA3TokenLabel(e.target.value)}
                    placeholder="Ex.: Token SafeNet 5110"
                    className="mt-1 w-full rounded-lg border border-[#DCE3EE] dark:border-[#223654] bg-white dark:bg-[#0F1E34] px-2.5 py-1.5 text-xs font-normal text-[#0B1F40] dark:text-[#F1F3F8]"
                  />
                </label>
                <label className="block text-[11px] font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
                  Autoridade Certificadora (AC)
                  <input
                    type="text"
                    value={a3IssuerCn}
                    onChange={(e) => setA3IssuerCn(e.target.value)}
                    placeholder="Ex.: AC Certisign RFB G5"
                    className="mt-1 w-full rounded-lg border border-[#DCE3EE] dark:border-[#223654] bg-white dark:bg-[#0F1E34] px-2.5 py-1.5 text-xs font-normal text-[#0B1F40] dark:text-[#F1F3F8]"
                  />
                </label>
                <label className="block text-[11px] font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
                  Nome do Titular
                  <input
                    type="text"
                    value={a3SignerName}
                    onChange={(e) => setA3SignerName(e.target.value)}
                    placeholder="Nome ou Razão Social"
                    className="mt-1 w-full rounded-lg border border-[#DCE3EE] dark:border-[#223654] bg-white dark:bg-[#0F1E34] px-2.5 py-1.5 text-xs font-normal text-[#0B1F40] dark:text-[#F1F3F8]"
                  />
                </label>
                <label className="block text-[11px] font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
                  CPF / CNPJ do Titular
                  <input
                    type="text"
                    value={a3SignerDoc}
                    onChange={(e) => setA3SignerDoc(e.target.value)}
                    placeholder="000.000.000-00"
                    className="mt-1 w-full rounded-lg border border-[#DCE3EE] dark:border-[#223654] bg-white dark:bg-[#0F1E34] px-2.5 py-1.5 text-xs font-normal font-mono-num text-[#0B1F40] dark:text-[#F1F3F8]"
                  />
                </label>
                <label className="block text-[11px] font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
                  Empresa vinculada
                  <select
                    value={a3CompanyId}
                    onChange={(e) => setA3CompanyId(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-[#DCE3EE] dark:border-[#223654] bg-white dark:bg-[#0F1E34] px-2.5 py-1.5 text-xs font-normal text-[#0B1F40] dark:text-[#F1F3F8]"
                  >
                    <option value="">Escritório / Uso Geral</option>
                    {activeClients.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.nome}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="block text-[11px] font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
                  Data de emissão
                  <input
                    type="date"
                    aria-label="Data de emissão do Token A3"
                    value={a3ValidFrom}
                    onChange={(e) => setA3ValidFrom(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-[#DCE3EE] dark:border-[#223654] bg-white dark:bg-[#0F1E34] px-2.5 py-1.5 text-xs font-normal font-mono-num text-[#0B1F40] dark:text-[#F1F3F8]"
                  />
                </label>
                <label className="block text-[11px] font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
                  Data de validade
                  <input
                    type="date"
                    aria-label="Data de vencimento do Token A3"
                    value={a3ValidTo}
                    onChange={(e) => setA3ValidTo(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-[#DCE3EE] dark:border-[#223654] bg-white dark:bg-[#0F1E34] px-2.5 py-1.5 text-xs font-normal font-mono-num text-[#0B1F40] dark:text-[#F1F3F8]"
                  />
                </label>
              </div>

              {hasSavedA3 && (
                <label className="block text-[11px] font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
                  Motivo da atualização
                  <input
                    type="text"
                    value={a3ReplaceReason}
                    onChange={(e) => setA3ReplaceReason(e.target.value)}
                    placeholder="Ex.: Renovação do Token A3"
                    className="mt-1 w-full max-w-md rounded-lg border border-[#DCE3EE] dark:border-[#223654] bg-white dark:bg-[#0F1E34] px-2.5 py-1.5 text-xs font-normal text-[#0B1F40] dark:text-[#F1F3F8]"
                  />
                </label>
              )}

              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setEditingA3(false)}
                  className="rounded-lg border border-[#DCE3EE] dark:border-[#223654] px-3 py-1.5 text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3] cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="rounded-lg bg-[#0B1F40] dark:bg-[#D4A437] text-white dark:text-[#1A1305] px-3.5 py-1.5 text-xs font-bold hover:brightness-110 transition cursor-pointer"
                >
                  {hasSavedA3 ? 'Salvar Atualização A3' : 'Salvar Certificado A3'}
                </button>
              </div>
            </form>
          )}
        </div>
      )}
    </div>
  );
}
