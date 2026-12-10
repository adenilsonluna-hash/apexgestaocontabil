import { ChangeEvent, FormEvent, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Building2,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Copy,
  Download,
  ExternalLink,
  Eye,
  FileCheck2,
  FolderPlus,
  Globe,
  KeyRound,
  Loader2,
  MapPin,
  RefreshCw,
  Search,
  ShieldCheck,
  Trash2,
  Upload,
  UserCheck,
  Zap,
} from 'lucide-react';
import type {
  AppState,
  CertidaoRecord,
  CertidaoSearchKind,
  Client,
  DocumentItem,
} from '../types/apex';
import { onlyDigits } from '../utils/brDocuments';
import {
  addDaysToIsoDate,
  BRAZIL_UF_OPTIONS,
  buildCertidaoProtocol,
  buildRequiredCertidoesCatalog,
  CertidaoCatalogItem,
  CertidaoLookupProfile,
  computeCertidaoExpirationStatus,
  detectCertidaoSearchKind,
  formatCertidaoQueryValue,
  formatInscricaoEstadual,
  lookupBasesForCertidoes,
  normalizeUf,
  validateCertidaoQuery,
} from '../utils/certidoes';
import { formatDate, todayIso, uid } from '../utils/format';
import { ClientDriveSyncHandler } from '../utils/googleDrive';
import { inspectOfficialCertidaoPdf } from '../utils/officialCertidaoPdfReader';
import {
  deleteStoredBlob,
  getUploadedBlob,
  storeUploadedBlob,
  triggerDownload,
} from '../utils/storage';
import { buildPdfPreviewTarget } from '../utils/confirmDelete';
import { useConfirmAction } from './ConfirmDialogContext';
import { PreviewTarget } from './FilePreviewModal';

interface CertidoesRenewalWorkspaceProps {
  state: AppState;
  activeClientId?: string;
  canDelete: boolean;
  canSendToClientArea?: boolean;
  onUpdateState: (updater: (prev: AppState) => AppState, auditAction?: string) => void;
  onPreviewFile: (target: PreviewTarget) => void;
  onNotify: (msg: string, isOk?: boolean) => void;
  onSyncFileToClientDrive?: ClientDriveSyncHandler;
  onOpenApiConfig?: () => void;
}

type HistoryStatusFilter = 'todas' | 'oficial' | 'aguardando' | 'vencendo' | 'vencida';

type ApiProviderId = 'serpro' | 'infosimples';

interface ApiProviderInfo {
  id: ApiProviderId;
  nome: string;
  descricao: string;
  configured: boolean;
  envVars: string[];
  supportedCertidaoIds: string[];
  docsUrl: string;
}

interface ApiIntegrationStatus {
  serproCndConfigured: boolean;
  infosimplesConfigured: boolean;
  anyApiConfigured: boolean;
  activeProviders: ApiProviderId[];
  supportedCertidaoIds: string[];
  providers: ApiProviderInfo[];
}

interface ProviderTestResult {
  id: ApiProviderId;
  nome: string;
  status: 'ok' | 'nao_configurada' | 'erro_autenticacao' | 'erro_conexao';
  message: string;
  httpStatus?: number;
}

const DEFAULT_API_STATUS: ApiIntegrationStatus = {
  serproCndConfigured: false,
  infosimplesConfigured: false,
  anyApiConfigured: false,
  activeProviders: [],
  supportedCertidaoIds: [],
  providers: [
    {
      id: 'serpro',
      nome: 'SERPRO — Consulta CND (Receita Federal / PGFN)',
      descricao:
        'API oficial do Governo Federal para emissão automática em PDF da Certidão Conjunta RFB/PGFN (CNPJ e CPF).',
      configured: false,
      envVars: ['SERPRO_CONSUMER_KEY', 'SERPRO_CONSUMER_SECRET'],
      supportedCertidaoIds: ['cnd_federal'],
      docsUrl: 'https://loja.serpro.gov.br/consultacnd',
    },
    {
      id: 'infosimples',
      nome: 'Infosimples API v2 — Certidões Oficiais Completas',
      descricao:
        'Emite e baixa os PDFs oficiais diretamente da RFB/PGFN, Caixa (FGTS), TST (CNDT), SEFAZ (27 UFs), SINTEGRA, Cartão CNPJ e Simples Nacional.',
      configured: false,
      envVars: ['INFOSIMPLES_API_TOKEN'],
      supportedCertidaoIds: [
        'cnd_federal',
        'crf_fgts',
        'cndt_trabalhista',
        'cnd_estadual',
        'sintegra_ccc',
        'cnd_municipal',
        'cartao_cnpj',
        'simples_nacional',
      ],
      docsUrl: 'https://infosimples.com/consultas/',
    },
  ],
};

const SEARCH_KIND_OPTIONS: Array<{
  id: CertidaoSearchKind;
  label: string;
  placeholder: string;
  helper: string;
}> = [
  {
    id: 'cnpj',
    label: 'CNPJ',
    placeholder: '00.000.000/0001-00',
    helper:
      'Consulta a empresa na Receita Federal e libera o acesso direto aos sites oficiais de todas as certidões exigidas.',
  },
  {
    id: 'cpf',
    label: 'CPF',
    placeholder: '000.000.000-00',
    helper:
      'Valida o CPF na RFB e libera os links diretos nos portais oficiais para emissão das certidões de Pessoa Física.',
  },
  {
    id: 'ie',
    label: 'Inscrição Estadual (IE)',
    placeholder: 'Ex.: 110042490114',
    helper:
      'Exige informar o Estado (UF) para abrir diretamente o portal oficial da SEFAZ e SINTEGRA/CCC estadual.',
  },
];

const ESFERA_STYLE: Record<CertidaoCatalogItem['esfera'], string> = {
  Federal:
    'bg-blue-50 text-blue-800 border-blue-200 dark:bg-blue-950/40 dark:text-blue-200 dark:border-blue-900',
  Estadual:
    'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/40 dark:text-amber-200 dark:border-amber-900',
  Municipal:
    'bg-teal-50 text-teal-800 border-teal-200 dark:bg-teal-950/40 dark:text-teal-200 dark:border-teal-900',
  Trabalhista:
    'bg-indigo-50 text-indigo-800 border-indigo-200 dark:bg-indigo-950/40 dark:text-indigo-200 dark:border-indigo-900',
  Judicial:
    'bg-purple-50 text-purple-800 border-purple-200 dark:bg-purple-950/40 dark:text-purple-200 dark:border-purple-900',
  Societária:
    'bg-slate-100 text-slate-800 border-slate-200 dark:bg-slate-800/60 dark:text-slate-200 dark:border-slate-700',
};

const safeHttpsUrl = (url: string): string =>
  typeof url === 'string' && url.startsWith('https://') ? url : 'https://www.gov.br/pt-br/servicos';

const base64ToPdfBlob = (base64: string): Blob => {
  const clean = base64.replace(/^data:application\/pdf;base64,/, '').replace(/\s+/g, '');
  const binary = atob(clean);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: 'application/pdf' });
};

export function CertidoesRenewalWorkspace({
  state,
  activeClientId,
  canDelete,
  canSendToClientArea = true,
  onUpdateState,
  onPreviewFile,
  onNotify,
  onSyncFileToClientDrive,
  onOpenApiConfig,
}: CertidoesRenewalWorkspaceProps) {
  const { confirmDelete } = useConfirmAction();
  const [selectedClientId, setSelectedClientId] = useState<string>(activeClientId || '');
  const [searchKind, setSearchKind] = useState<CertidaoSearchKind>('cnpj');
  const [documentValue, setDocumentValue] = useState<string>('');
  const [uf, setUf] = useState<string>('');
  const [municipio, setMunicipio] = useState<string>('');
  const [inscricaoEstadual, setInscricaoEstadual] = useState<string>('');
  const [customHolderName, setCustomHolderName] = useState<string>('');

  const [isLookingUp, setIsLookingUp] = useState<boolean>(false);
  const [lookupError, setLookupError] = useState<string>('');
  const [profile, setProfile] = useState<CertidaoLookupProfile | null>(null);

  const [apiStatus, setApiStatus] = useState<ApiIntegrationStatus>(DEFAULT_API_STATUS);
  const [showApiDetails, setShowApiDetails] = useState<boolean>(false);
  const [isTestingApis, setIsTestingApis] = useState<boolean>(false);
  const [apiTestResults, setApiTestResults] = useState<ProviderTestResult[] | null>(null);
  const [downloadingApiId, setDownloadingApiId] = useState<string | null>(null);
  const [batchApiProgress, setBatchApiProgress] = useState<{
    running: boolean;
    current: number;
    total: number;
    label: string;
  } | null>(null);
  const [attachingTarget, setAttachingTarget] = useState<
    { mode: 'catalog'; item: CertidaoCatalogItem } | { mode: 'record'; record: CertidaoRecord } | null
  >(null);
  const [isReadingPdf, setIsReadingPdf] = useState<boolean>(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [historySearch, setHistorySearch] = useState<string>('');
  const [historyFilter, setHistoryFilter] = useState<HistoryStatusFilter>('todas');

  const currentTodayIso = todayIso();

  const activeClients = useMemo(
    () => (state.c || []).filter((c) => c.st !== 'inativo'),
    [state.c],
  );

  // Detect configured official APIs on the server (SERPRO + Infosimples v2)
  useEffect(() => {
    let active = true;
    fetch('/api/certidoes/integracoes', { headers: { Accept: 'application/json' } })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: ({ ok?: boolean } & Partial<ApiIntegrationStatus>) | null) => {
        if (active && data?.ok) {
          setApiStatus({
            serproCndConfigured: Boolean(data.serproCndConfigured),
            infosimplesConfigured: Boolean(data.infosimplesConfigured),
            anyApiConfigured: Boolean(data.anyApiConfigured),
            activeProviders: Array.isArray(data.activeProviders) ? data.activeProviders : [],
            supportedCertidaoIds: Array.isArray(data.supportedCertidaoIds)
              ? data.supportedCertidaoIds
              : [],
            providers:
              Array.isArray(data.providers) && data.providers.length > 0
                ? data.providers
                : DEFAULT_API_STATUS.providers,
          });
        }
      })
      .catch(() => {
        // Silent fallback: official portals always work directly
      });
    return () => {
      active = false;
    };
  }, []);

  const handleTestOfficialApis = async () => {
    setIsTestingApis(true);
    setShowApiDetails(true);
    try {
      const res = await fetch('/api/certidoes/testar-integracoes', {
        method: 'POST',
        headers: { Accept: 'application/json', 'X-Requested-With': 'apex-ui' },
      });
      const data = (await res.json()) as {
        ok?: boolean;
        results?: ProviderTestResult[];
      } & Partial<ApiIntegrationStatus>;

      if (data?.ok) {
        setApiStatus({
          serproCndConfigured: Boolean(data.serproCndConfigured),
          infosimplesConfigured: Boolean(data.infosimplesConfigured),
          anyApiConfigured: Boolean(data.anyApiConfigured),
          activeProviders: Array.isArray(data.activeProviders) ? data.activeProviders : [],
          supportedCertidaoIds: Array.isArray(data.supportedCertidaoIds)
            ? data.supportedCertidaoIds
            : [],
          providers:
            Array.isArray(data.providers) && data.providers.length > 0
              ? data.providers
              : DEFAULT_API_STATUS.providers,
        });
        const results = Array.isArray(data.results) ? data.results : [];
        setApiTestResults(results);
        const okCount = results.filter((r) => r.status === 'ok').length;
        if (okCount > 0) {
          onNotify(
            `${okCount} API(s) oficial(is) conectada(s) e pronta(s) para download automático.`,
            true,
          );
        } else {
          onNotify(
            'Nenhuma credencial de API está ativa no servidor ainda. Configure os Secrets no servidor ou use "Baixar no Site Oficial".',
            false,
          );
        }
      } else {
        onNotify('Não foi possível verificar as integrações de API no servidor.', false);
      }
    } catch {
      onNotify('Falha ao conectar com o servidor para testar as APIs oficiais.', false);
    } finally {
      setIsTestingApis(false);
    }
  };

  const applyClientToForm = (client: Client | undefined) => {
    if (!client) return;
    const digits = onlyDigits(client.doc);
    const kind = detectCertidaoSearchKind(digits, digits.length === 11 ? 'cpf' : 'cnpj');
    setSearchKind(kind);
    setDocumentValue(formatCertidaoQueryValue(digits, kind));
    setUf(normalizeUf(client.enderecoDetalhado?.uf));
    setMunicipio(client.enderecoDetalhado?.cidade || '');
    setCustomHolderName(client.nome || '');
    setLookupError('');
  };

  useEffect(() => {
    if (activeClientId) {
      setSelectedClientId(activeClientId);
      const found = (state.c || []).find((c) => c.id === activeClientId);
      if (found) {
        applyClientToForm(found);
      }
    }
  }, [activeClientId, state.c]);

  const handleSelectClient = (clientId: string) => {
    setSelectedClientId(clientId);
    if (!clientId) return;
    const found = (state.c || []).find((c) => c.id === clientId);
    if (found) {
      applyClientToForm(found);
    }
  };

  const handleSwitchKind = (kind: CertidaoSearchKind) => {
    setSearchKind(kind);
    setLookupError('');
    setDocumentValue((prev) => formatCertidaoQueryValue(prev, kind));
  };

  const handleDocumentChange = (raw: string) => {
    setLookupError('');
    setDocumentValue(formatCertidaoQueryValue(raw, searchKind));
  };

  const liveValidation = useMemo(
    () => validateCertidaoQuery({ searchKind, documentValue, uf }),
    [searchKind, documentValue, uf],
  );

  const copyDocumentToClipboard = async (digitsOnly: string, label: string, silent = false) => {
    const value = digitsOnly || onlyDigits(documentValue);
    if (!value) return;
    try {
      await navigator.clipboard.writeText(value);
      if (!silent) {
        onNotify(`${label} (${value}) copiado. Cole no site oficial para baixar a certidão.`, true);
      }
    } catch {
      if (!silent) {
        onNotify(`Número para consulta no site oficial: ${value}`, true);
      }
    }
  };

  const handleLookupBases = async (e?: FormEvent) => {
    if (e) e.preventDefault();
    setLookupError('');

    const validation = validateCertidaoQuery({ searchKind, documentValue, uf });
    if (!validation.ok) {
      setLookupError(validation.error || 'Verifique os dados informados para consultar as bases.');
      return;
    }

    setIsLookingUp(true);
    try {
      const selectedClient = selectedClientId
        ? (state.c || []).find((c) => c.id === selectedClientId)
        : undefined;

      const res = await lookupBasesForCertidoes({
        searchKind,
        documentValue,
        uf,
        municipio,
        inscricaoEstadual,
        state,
        selectedClient,
      });

      if (!res.ok) {
        setLookupError(res.message);
        setProfile(null);
        return;
      }

      const resolvedProfile: CertidaoLookupProfile = {
        ...res.profile,
        razaoSocial:
          customHolderName.trim() &&
          (res.profile.searchKind === 'ie' || res.profile.razaoSocial.startsWith('Contribuinte'))
            ? customHolderName.trim()
            : res.profile.razaoSocial,
      };

      setProfile(resolvedProfile);
      if (resolvedProfile.uf && !uf) {
        setUf(resolvedProfile.uf);
      }
      if (resolvedProfile.municipio && !municipio) {
        setMunicipio(resolvedProfile.municipio);
      }
      if (resolvedProfile.matchedClientId && !selectedClientId) {
        setSelectedClientId(resolvedProfile.matchedClientId);
      }
      onNotify(
        `Bases consultadas: ${resolvedProfile.catalog.length} portal(is) oficial(is) pronto(s) para ${resolvedProfile.razaoSocial}.`,
        true,
      );
    } finally {
      setIsLookingUp(false);
    }
  };

  const handleInlineUfChange = (nextUf: string) => {
    const normalized = normalizeUf(nextUf);
    setUf(normalized);
    if (!profile) return;
    const updatedCatalog = buildRequiredCertidoesCatalog({
      searchKind: profile.searchKind,
      uf: normalized,
      municipio: profile.municipio || municipio,
      documentDigits: profile.documentoDigitos,
    });
    setProfile({
      ...profile,
      uf: normalized,
      catalog: updatedCatalog,
    });
  };

  // Called when user clicks "Baixar no Site Oficial" on a certificate card:
  // 1) Copies CNPJ/CPF/IE to clipboard so pasting into RFB/Caixa/TST/SEFAZ is instant.
  // 2) Records/tracks the request as "aguardando_portal" until the user attaches the downloaded official PDF.
  const handleOpenOfficialPortal = (item: CertidaoCatalogItem) => {
    if (!profile) return;
    const docDigits =
      item.id === 'sintegra_ccc' && profile.inscricaoEstadual
        ? onlyDigits(profile.inscricaoEstadual)
        : profile.documentoDigitos;
    const docLabel =
      item.id === 'sintegra_ccc' && profile.inscricaoEstadual
        ? 'IE'
        : profile.searchKind.toUpperCase();

    void copyDocumentToClipboard(docDigits, docLabel, false);

    // Avoid duplicating an already-pending entry for the same doc + certidaoId today
    const existingPending = (state.certidoes || []).find(
      (c) =>
        c.certidaoId === item.id &&
        onlyDigits(c.documento) === profile.documentoDigitos &&
        c.statusEmissao === 'aguardando_portal',
    );
    if (existingPending) return;

    const emitidaEm = todayIso();
    const validaAte = addDaysToIsoDate(emitidaEm, item.validadeDias);
    const seq = (state.certidoes?.length || 0) + 1;
    const protocolo = buildCertidaoProtocol(item.sigla, emitidaEm, String(seq).padStart(4, '0'));

    const pendingRecord: CertidaoRecord = {
      id: uid(),
      clientId: selectedClientId || profile.matchedClientId || undefined,
      clientName: profile.razaoSocial,
      searchKind: profile.searchKind,
      documento: profile.documentoFormatado,
      inscricaoEstadual:
        profile.inscricaoEstadual || formatInscricaoEstadual(inscricaoEstadual) || undefined,
      uf: profile.uf || uf || undefined,
      municipio: profile.municipio || municipio || undefined,
      situacaoCadastral: profile.situacaoCadastral,
      certidaoId: item.id,
      certidaoNome: item.nome,
      orgao: item.orgao,
      esfera: item.esfera,
      protocolo,
      codigoVerificacao: 'Aguardando PDF oficial',
      statusEmissao: 'aguardando_portal',
      emitidaEm,
      validaAte,
      portalUrl: safeHttpsUrl(item.portalUrl),
      fonteConsulta: `Portal Oficial — ${item.orgao}`,
      observacao: 'Portal oficial aberto para emissão direta. Anexe o PDF oficial baixado.',
      criadoEm: Date.now(),
    };

    onUpdateState(
      (prev) => ({
        ...prev,
        certidoes: [pendingRecord, ...(prev.certidoes || [])],
      }),
      `Portal oficial aberto: ${item.nome} (${profile.razaoSocial})`,
    );
  };

  // Direct automated official download via configured server API (SERPRO CND / Infosimples v2)
  const handleDownloadDirectViaOfficialApi = async (
    item: CertidaoCatalogItem,
    options?: { silent?: boolean; skipBrowserDownload?: boolean },
  ): Promise<boolean> => {
    if (!profile) return false;
    setDownloadingApiId(item.id);
    try {
      const res = await fetch('/api/certidoes/emitir-oficial', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          'X-Requested-With': 'apex-ui',
        },
        body: JSON.stringify({
          certidaoId: item.id,
          searchKind: profile.searchKind,
          documentValue: profile.documentoDigitos,
          uf: profile.uf || uf,
          municipio: profile.municipio || municipio,
          inscricaoEstadual: profile.inscricaoEstadual || inscricaoEstadual,
        }),
      });
      const payload = (await res.json()) as {
        ok?: boolean;
        source?: 'serpro_oficial' | 'infosimples_oficial';
        providerLabel?: string;
        pdfBase64?: string;
        codigoControle?: string;
        emitidaEmIso?: string;
        validaAteIso?: string;
        situacaoOficial?: string;
        fileName?: string;
        portalUrl?: string;
        reason?: string;
        error?: string;
      };

      if (payload.ok && payload.pdfBase64) {
        const blob = base64ToPdfBlob(payload.pdfBase64);
        const fileName =
          payload.fileName || `certidao-oficial-${item.id}-${profile.documentoDigitos}.pdf`;
        const recId = uid();
        const aid = `cert-oficial-${recId}`;
        await storeUploadedBlob(aid, blob);

        const emitidaEm = payload.emitidaEmIso || todayIso();
        const validaAte = payload.validaAteIso || addDaysToIsoDate(emitidaEm, item.validadeDias);
        const seq = (state.certidoes?.length || 0) + 1;
        const protocolo =
          payload.codigoControle ||
          buildCertidaoProtocol(item.sigla, emitidaEm, String(seq).padStart(4, '0'));
        const sourceLabel =
          payload.providerLabel ||
          (payload.source === 'serpro_oficial'
            ? 'API Oficial SERPRO / Receita Federal (PGFN)'
            : `API Oficial Infosimples — ${item.orgao}`);

        const officialRecord: CertidaoRecord = {
          id: recId,
          clientId: selectedClientId || profile.matchedClientId || undefined,
          clientName: profile.razaoSocial,
          searchKind: profile.searchKind,
          documento: profile.documentoFormatado,
          inscricaoEstadual: profile.inscricaoEstadual,
          uf: profile.uf || uf || undefined,
          municipio: profile.municipio || municipio || undefined,
          situacaoCadastral: payload.situacaoOficial || profile.situacaoCadastral,
          certidaoId: item.id,
          certidaoNome: item.nome,
          orgao: item.orgao,
          esfera: item.esfera,
          protocolo,
          codigoVerificacao: payload.codigoControle || 'PDF Oficial via API',
          statusEmissao: 'anexada_oficial',
          emitidaEm,
          validaAte,
          portalUrl: safeHttpsUrl(payload.portalUrl || item.portalUrl),
          fonteConsulta: sourceLabel,
          aid,
          fileName,
          observacao: `PDF oficial baixado automaticamente via ${sourceLabel}.`,
          criadoEm: Date.now(),
        };

        onUpdateState(
          (prev) => ({
            ...prev,
            certidoes: [
              officialRecord,
              ...(prev.certidoes || []).filter(
                (c) =>
                  !(
                    c.certidaoId === item.id &&
                    onlyDigits(c.documento) === profile.documentoDigitos &&
                    c.statusEmissao === 'aguardando_portal'
                  ),
              ),
            ],
          }),
          `Certidão oficial baixada via API (${item.sigla}): ${profile.razaoSocial}`,
        );

        if (!options?.skipBrowserDownload) {
          await triggerDownload(fileName, blob);
        }
        if (!options?.silent) {
          onNotify(`PDF oficial (${item.sigla}) baixado e arquivado com sucesso.`, true);
        }
        return true;
      }

      if (!options?.silent) {
        onNotify(
          payload.reason ||
            payload.error ||
            'Use o botão "Baixar no Site Oficial" para emitir diretamente no portal do órgão.',
          false,
        );
      }
      return false;
    } catch {
      if (!options?.silent) {
        onNotify(
          'Não foi possível conectar à API oficial. Utilize o botão "Baixar no Site Oficial".',
          false,
        );
      }
      return false;
    } finally {
      setDownloadingApiId(null);
    }
  };

  const isCertSupportedByActiveApi = (item: CertidaoCatalogItem): boolean => {
    if (!item.apiProviders || item.apiProviders.length === 0) return false;
    if (item.exigeUf && !(profile?.uf || uf)) return false;
    return item.apiProviders.some((p) => apiStatus.activeProviders.includes(p));
  };

  const handleBatchRenewViaApi = async () => {
    if (!profile) return;
    const eligible = profile.catalog.filter((item) => isCertSupportedByActiveApi(item));
    if (eligible.length === 0) {
      onNotify(
        'Nenhuma certidão deste cadastro está com API ativa no servidor (verifique a UF ou configure os Secrets).',
        false,
      );
      return;
    }

    let okCount = 0;
    let failCount = 0;
    for (let i = 0; i < eligible.length; i++) {
      const item = eligible[i];
      setBatchApiProgress({
        running: true,
        current: i + 1,
        total: eligible.length,
        label: item.sigla,
      });
      const ok = await handleDownloadDirectViaOfficialApi(item, {
        silent: true,
        skipBrowserDownload: true,
      });
      if (ok) okCount += 1;
      else failCount += 1;
    }
    setBatchApiProgress(null);

    if (okCount > 0) {
      onNotify(
        `Renovação em lote concluída: ${okCount} PDF(s) oficial(is) baixado(s) e arquivado(s)${failCount > 0 ? ` (${failCount} exigiu(ram) portal oficial)` : ''}.`,
        true,
      );
    } else {
      onNotify(
        'As APIs não retornaram PDFs automáticos para este documento. Use "Baixar no Site Oficial" nos cartões abaixo.',
        false,
      );
    }
  };

  // Trigger native file picker to attach an official PDF downloaded from RFB / Caixa / TST / SEFAZ
  const openAttachOfficialPdfPicker = (
    target:
      | { mode: 'catalog'; item: CertidaoCatalogItem }
      | { mode: 'record'; record: CertidaoRecord },
  ) => {
    setAttachingTarget(target);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
      fileInputRef.current.click();
    }
  };

  const handleOfficialPdfFileSelected = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    const target = attachingTarget;
    if (!file || !target) return;

    setIsReadingPdf(true);
    try {
      const inspected = await inspectOfficialCertidaoPdf(file);
      if (!inspected.ok) {
        onNotify(inspected.error, false);
        return;
      }

      const meta = inspected.metadata;
      const blob = new Blob([await file.arrayBuffer()], { type: 'application/pdf' });

      if (target.mode === 'catalog' && profile) {
        const { item } = target;
        const recId = uid();
        const aid = `cert-oficial-${recId}`;
        await storeUploadedBlob(aid, blob);

        const emitidaEm = meta.emitidaEmIso || todayIso();
        const validaAte = meta.validaAteIso || addDaysToIsoDate(emitidaEm, item.validadeDias);
        const seq = (state.certidoes?.length || 0) + 1;
        const codigoControle = meta.codigoControle || 'PDF Oficial Anexado';
        const protocolo =
          meta.codigoControle ||
          buildCertidaoProtocol(item.sigla, emitidaEm, String(seq).padStart(4, '0'));

        const officialRecord: CertidaoRecord = {
          id: recId,
          clientId: selectedClientId || profile.matchedClientId || undefined,
          clientName: profile.razaoSocial,
          searchKind: profile.searchKind,
          documento: profile.documentoFormatado,
          inscricaoEstadual:
            profile.inscricaoEstadual || formatInscricaoEstadual(inscricaoEstadual) || undefined,
          uf: profile.uf || uf || undefined,
          municipio: profile.municipio || municipio || undefined,
          situacaoCadastral: meta.situacaoOficial || profile.situacaoCadastral,
          certidaoId: item.id,
          certidaoNome: item.nome,
          orgao: meta.orgaoDetectado || item.orgao,
          esfera: item.esfera,
          protocolo,
          codigoVerificacao: codigoControle,
          statusEmissao: 'anexada_oficial',
          emitidaEm,
          validaAte,
          portalUrl: safeHttpsUrl(item.portalUrl),
          fonteConsulta: `PDF Oficial baixado — ${meta.orgaoDetectado || item.orgao}`,
          aid,
          fileName: file.name,
          observacao: meta.validaAteIso
            ? `Validade oficial (${formatDate(meta.validaAteIso)}) lida diretamente do PDF do órgão.`
            : 'PDF oficial anexado diretamente do portal do órgão.',
          criadoEm: Date.now(),
        };

        onUpdateState(
          (prev) => ({
            ...prev,
            certidoes: [
              officialRecord,
              ...(prev.certidoes || []).filter(
                (c) =>
                  !(
                    c.certidaoId === item.id &&
                    onlyDigits(c.documento) === profile.documentoDigitos &&
                    c.statusEmissao === 'aguardando_portal'
                  ),
              ),
            ],
          }),
          `PDF oficial anexado: ${item.nome} (${profile.razaoSocial})`,
        );

        onNotify(
          meta.validaAteIso
            ? `PDF oficial "${file.name}" anexado! Validade oficial detectada até ${formatDate(meta.validaAteIso)}.`
            : `PDF oficial "${file.name}" anexado e arquivado com sucesso.`,
          true,
        );
      } else if (target.mode === 'record') {
        const rec = target.record;
        const aid = `cert-oficial-${rec.id}-${Date.now()}`;
        await storeUploadedBlob(aid, blob);

        const emitidaEm = meta.emitidaEmIso || todayIso();
        const validaAte = meta.validaAteIso || rec.validaAte;
        const codigoControle = meta.codigoControle || 'PDF Oficial Anexado';

        onUpdateState(
          (prev) => ({
            ...prev,
            certidoes: (prev.certidoes || []).map((c) =>
              c.id === rec.id
                ? {
                    ...c,
                    aid,
                    fileName: file.name,
                    statusEmissao: 'anexada_oficial',
                    emitidaEm,
                    validaAte,
                    protocolo: meta.codigoControle || c.protocolo,
                    codigoVerificacao: codigoControle,
                    situacaoCadastral: meta.situacaoOficial || c.situacaoCadastral,
                    fonteConsulta: `PDF Oficial baixado — ${meta.orgaoDetectado || c.orgao}`,
                    observacao: meta.validaAteIso
                      ? `Validade oficial (${formatDate(meta.validaAteIso)}) lida diretamente do PDF do órgão.`
                      : 'PDF oficial anexado diretamente do portal do órgão.',
                  }
                : c,
            ),
          }),
          `PDF oficial anexado ao controle: ${rec.certidaoNome} (${rec.clientName})`,
        );

        onNotify(
          meta.validaAteIso
            ? `PDF oficial anexado! Validade lida do documento: ${formatDate(meta.validaAteIso)}.`
            : `PDF oficial "${file.name}" anexado com sucesso.`,
          true,
        );
      }
    } finally {
      setIsReadingPdf(false);
      setAttachingTarget(null);
    }
  };

  const handlePreviewOfficialRecord = async (record: CertidaoRecord) => {
    if (!record.aid) {
      onNotify(
        'Esta certidão ainda aguarda o anexo do PDF oficial baixado do site do órgão.',
        false,
      );
      return;
    }
    const blob = await getUploadedBlob(record.aid);
    if (!blob) {
      onNotify('Arquivo PDF oficial não encontrado no armazenamento local. Anexe novamente.', false);
      return;
    }
    onPreviewFile(
      buildPdfPreviewTarget({
        name: record.fileName || `${record.certidaoNome}.pdf`,
        blob,
        aid: record.aid,
      }),
    );
  };

  const handleDownloadOfficialRecord = async (record: CertidaoRecord) => {
    if (!record.aid) {
      onNotify('Anexe primeiro o PDF oficial baixado no site do órgão.', false);
      return;
    }
    const blob = await getUploadedBlob(record.aid);
    if (!blob) {
      onNotify('Arquivo PDF oficial indisponível. Anexe novamente.', false);
      return;
    }
    await triggerDownload(record.fileName || `certidao-oficial-${record.protocolo}.pdf`, blob);
  };

  const handleSendOfficialRecordToClientArea = async (record: CertidaoRecord) => {
    if (!record.aid || record.statusEmissao !== 'anexada_oficial') {
      onNotify('Anexe primeiro o PDF oficial baixado do site do órgão para enviar ao cliente.', false);
      return;
    }
    const targetClientId = record.clientId || selectedClientId || activeClientId;
    if (!targetClientId) {
      onNotify(
        'Selecione uma empresa cadastrada no campo "Empresa cadastrada" para publicar na Área do Cliente.',
        false,
      );
      return;
    }

    const blob = await getUploadedBlob(record.aid);
    if (!blob) {
      onNotify('PDF oficial indisponível no navegador. Anexe o arquivo novamente.', false);
      return;
    }
    const url = URL.createObjectURL(blob);
    const docId = uid();
    const docItem: DocumentItem = {
      id: docId,
      cli: targetClientId,
      nome: record.fileName || `${record.certidaoNome} - Oficial.pdf`,
      aid: record.aid,
      url,
      tam: blob.size,
      tipo: 'doc',
      cat: 'doc',
      tp: 'Certidões Negativas',
      dir: 'e',
      ref: record.emitidaEm.slice(0, 7),
      desc: `Certidão Oficial (${record.orgao}) · Válida até ${formatDate(record.validaAte)} · Controle ${record.codigoVerificacao}`,
      venc: record.validaAte,
      vis: true,
      data: record.emitidaEm,
    };

    onUpdateState(
      (prev) => ({
        ...prev,
        d: [docItem, ...prev.d],
        certidoes: (prev.certidoes || []).map((c) =>
          c.id === record.id
            ? { ...c, clientId: targetClientId, docAreaClienteId: docId }
            : c,
        ),
      }),
      `Certidão oficial publicada na Área do Cliente: ${record.certidaoNome}`,
    );

    if (onSyncFileToClientDrive) {
      void onSyncFileToClientDrive({
        clientId: targetClientId,
        filename: docItem.nome,
        blob,
        description: `Certidão Oficial ${record.certidaoNome} (${record.codigoVerificacao})`,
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

    onNotify('Certidão oficial publicada na Área do Cliente.', true);
  };

  const handleDeleteRecord = async (record: CertidaoRecord) => {
    if (!canDelete) return;
    const confirmed = await confirmDelete({
      entityKind: 'certidão',
      entityName: record.certidaoNome,
      extraDetail: `Órgão: ${record.orgao}.`,
    });
    if (!confirmed) return;
    if (record.aid && !record.docAreaClienteId) {
      await deleteStoredBlob(record.aid);
    }
    onUpdateState(
      (prev) => ({
        ...prev,
        certidoes: (prev.certidoes || []).filter((c) => c.id !== record.id),
      }),
      `Registro de certidão removido: ${record.certidaoNome}`,
    );
    onNotify('Registro removido do histórico.', true);
  };

  const scopedHistory = useMemo(() => {
    const all = state.certidoes || [];
    if (!activeClientId) return all;
    return all.filter((c) => c.clientId === activeClientId);
  }, [state.certidoes, activeClientId]);

  const kpis = useMemo(() => {
    let oficiais = 0;
    let aguardando = 0;
    let vencendo = 0;
    let vencidas = 0;
    for (const rec of scopedHistory) {
      if (rec.statusEmissao === 'anexada_oficial') {
        oficiais += 1;
      } else {
        aguardando += 1;
      }
      const exp = computeCertidaoExpirationStatus(rec.validaAte, currentTodayIso);
      if (exp.status === 'vencendo') vencendo += 1;
      else if (exp.status === 'vencida') vencidas += 1;
    }
    return { total: scopedHistory.length, oficiais, aguardando, vencendo, vencidas };
  }, [scopedHistory, currentTodayIso]);

  const filteredHistory = useMemo(() => {
    const q = historySearch.trim().toLowerCase();
    return scopedHistory.filter((rec) => {
      const exp = computeCertidaoExpirationStatus(rec.validaAte, currentTodayIso);
      if (historyFilter === 'oficial' && rec.statusEmissao !== 'anexada_oficial') return false;
      if (historyFilter === 'aguardando' && rec.statusEmissao === 'anexada_oficial') return false;
      if (historyFilter === 'vencendo' && exp.status !== 'vencendo') return false;
      if (historyFilter === 'vencida' && exp.status !== 'vencida') return false;
      if (!q) return true;
      const haystack = [
        rec.certidaoNome,
        rec.clientName,
        rec.documento,
        rec.inscricaoEstadual,
        rec.orgao,
        rec.uf,
        rec.protocolo,
        rec.codigoVerificacao,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [scopedHistory, historySearch, historyFilter, currentTodayIso]);

  const activeKindMeta =
    SEARCH_KIND_OPTIONS.find((k) => k.id === searchKind) || SEARCH_KIND_OPTIONS[0];

  const latestOfficialByCertId = useMemo(() => {
    const map = new Map<string, CertidaoRecord>();
    if (!profile) return map;
    for (const rec of state.certidoes || []) {
      if (onlyDigits(rec.documento) !== profile.documentoDigitos) continue;
      if (!map.has(rec.certidaoId)) {
        map.set(rec.certidaoId, rec);
      }
    }
    return map;
  }, [state.certidoes, profile]);

  return (
    <div className="space-y-4">
      {/* Hidden input for attaching authentic official PDFs downloaded from government portals */}
      <input
        ref={fileInputRef}
        type="file"
        accept="application/pdf,.pdf"
        onChange={handleOfficialPdfFileSelected}
        className="hidden"
        aria-label="Anexar PDF oficial baixado do site do órgão"
      />

      {/* KPI Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-xl border border-emerald-200 dark:border-emerald-900/60 bg-white dark:bg-[#111F36] p-3.5 shadow-xs">
          <div className="flex items-center justify-between text-[11px] font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-300">
            <span>PDFs Oficiais Arquivados</span>
            <ShieldCheck className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
          </div>
          <div className="mt-1.5 text-2xl font-extrabold font-mono-num text-emerald-700 dark:text-emerald-300">
            {kpis.oficiais}
          </div>
          <p className="text-[11px] text-[#5A6A85] dark:text-[#9AA8C0] mt-0.5">
            {activeClientId ? 'Empresa filtrada' : 'Emitidos nos sites oficiais'}
          </p>
        </div>

        <div className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] p-3.5 shadow-xs">
          <div className="flex items-center justify-between text-[11px] font-bold uppercase tracking-wider text-[#5A6A85] dark:text-[#9AA8C0]">
            <span>Aguardando Anexo Oficial</span>
            <Globe className="h-4 w-4 text-[#0B1F40] dark:text-[#D4A437]" />
          </div>
          <div className="mt-1.5 text-2xl font-extrabold font-mono-num text-[#0B1F40] dark:text-[#F1F3F8]">
            {kpis.aguardando}
          </div>
          <p className="text-[11px] text-[#5A6A85] dark:text-[#9AA8C0] mt-0.5">
            Portais abertos para download
          </p>
        </div>

        <div className="rounded-xl border border-amber-200 dark:border-amber-900/60 bg-white dark:bg-[#111F36] p-3.5 shadow-xs">
          <div className="flex items-center justify-between text-[11px] font-bold uppercase tracking-wider text-amber-700 dark:text-amber-300">
            <span>Vencendo (≤15d)</span>
            <Clock className="h-4 w-4 text-amber-600 dark:text-amber-400" />
          </div>
          <div className="mt-1.5 text-2xl font-extrabold font-mono-num text-amber-700 dark:text-amber-300">
            {kpis.vencendo}
          </div>
          <p className="text-[11px] text-[#5A6A85] dark:text-[#9AA8C0] mt-0.5">
            Renovar no site oficial
          </p>
        </div>

        <div className="rounded-xl border border-rose-200 dark:border-rose-900/60 bg-white dark:bg-[#111F36] p-3.5 shadow-xs">
          <div className="flex items-center justify-between text-[11px] font-bold uppercase tracking-wider text-rose-700 dark:text-rose-300">
            <span>Vencidas</span>
            <AlertTriangle className="h-4 w-4 text-rose-600 dark:text-rose-400" />
          </div>
          <div className="mt-1.5 text-2xl font-extrabold font-mono-num text-rose-700 dark:text-rose-300">
            {kpis.vencidas}
          </div>
          <p className="text-[11px] text-[#5A6A85] dark:text-[#9AA8C0] mt-0.5">
            Exigem nova emissão oficial
          </p>
        </div>
      </div>

      {/* Official API Integration Readiness Panel (Server-side Secrets Only — Zero Client Secret Inputs) */}
      <div className="rounded-2xl border border-[#DCE3EE] dark:border-[#22314D] bg-white dark:bg-[#111F36] p-4 shadow-xs space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <div
              className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border ${
                apiStatus.anyApiConfigured
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300'
                  : 'border-[#D4DCE8] bg-[#F4F7FC] text-[#0B1F40] dark:border-[#2A3D5E] dark:bg-[#0C182B] dark:text-[#D4A437]'
              }`}
            >
              <KeyRound className="h-4 w-4" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-xs font-extrabold uppercase tracking-wider text-[#0B1F40] dark:text-[#F1F3F8]">
                  Integração com APIs Oficiais (Download Automático de PDF)
                </h3>
                {apiStatus.anyApiConfigured ? (
                  <span className="inline-flex items-center gap-1 rounded border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 px-2 py-0.5 text-[10px] font-bold text-emerald-800 dark:text-emerald-300">
                    <CheckCircle2 className="h-3 w-3" />
                    <span>
                      {apiStatus.activeProviders.length} API ativa (
                      {apiStatus.activeProviders
                        .map((p) => (p === 'serpro' ? 'SERPRO' : 'Infosimples'))
                        .join(' + ')}
                      )
                    </span>
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 rounded border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 px-2 py-0.5 text-[10px] font-bold text-amber-800 dark:text-amber-300">
                    <Zap className="h-3 w-3" />
                    <span>Pronto para credenciais no servidor</span>
                  </span>
                )}
              </div>
              <p className="text-[11px] text-[#5A6A85] dark:text-[#9AA8C0] mt-0.5">
                Suporte nativo à <strong>API SERPRO</strong> (Receita Federal / PGFN) e à{' '}
                <strong>Infosimples API v2</strong> (RFB, Caixa FGTS, TST, SEFAZ 27 UFs, SINTEGRA,
                Cartão CNPJ e Simples Nacional). Enquanto não configurar as chaves no servidor,
                todos os sites oficiais continuam disponíveis abaixo.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {onOpenApiConfig && (
              <button
                type="button"
                onClick={onOpenApiConfig}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#0B1F40] hover:bg-[#132E5C] dark:bg-[#D4A437] dark:hover:bg-[#E0B347] text-white dark:text-[#1A1305] px-3 py-1.5 text-[11px] font-bold transition cursor-pointer whitespace-nowrap"
              >
                <KeyRound className="h-3.5 w-3.5" />
                <span>Configurar Chaves API</span>
              </button>
            )}

            <button
              type="button"
              onClick={handleTestOfficialApis}
              disabled={isTestingApis}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#D4DCE8] dark:border-[#2A3D5E] bg-[#F8FAFD] dark:bg-[#0C182B] px-3 py-1.5 text-[11px] font-bold text-[#0B1F40] dark:text-[#F1F3F8] hover:border-[#0B1F40] dark:hover:border-[#D4A437] transition cursor-pointer disabled:opacity-60"
            >
              {isTestingApis ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <RefreshCw className="h-3.5 w-3.5" />
              )}
              <span>Testar Conexão API</span>
            </button>

            <button
              type="button"
              onClick={() => setShowApiDetails((prev) => !prev)}
              aria-expanded={showApiDetails}
              className="inline-flex items-center gap-1 rounded-lg border border-[#D4DCE8] dark:border-[#2A3D5E] bg-white dark:bg-[#0C182B] px-2.5 py-1.5 text-[11px] font-bold text-[#4B5A73] dark:text-[#B3BFD3] hover:text-[#0B1F40] dark:hover:text-white cursor-pointer"
            >
              <span>{showApiDetails ? 'Ocultar detalhes' : 'Ver detalhes'}</span>
              {showApiDetails ? (
                <ChevronUp className="h-3.5 w-3.5" />
              ) : (
                <ChevronDown className="h-3.5 w-3.5" />
              )}
            </button>
          </div>
        </div>

        {showApiDetails && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-2 border-t border-[#EDF1F7] dark:border-[#1E2E4A]">
            {apiStatus.providers.map((provider) => {
              const testRes = apiTestResults?.find((r) => r.id === provider.id);
              return (
                <div
                  key={provider.id}
                  className={`rounded-xl border p-3 space-y-2 ${
                    provider.configured
                      ? 'border-emerald-200 dark:border-emerald-900/70 bg-emerald-50/30 dark:bg-emerald-950/15'
                      : 'border-[#E0E4EC] dark:border-[#22314D] bg-[#F8FAFD] dark:bg-[#0C182B]'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-extrabold text-[#0B1F40] dark:text-[#F1F3F8]">
                      {provider.nome}
                    </span>
                    <span
                      className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] font-bold ${
                        provider.configured
                          ? 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300'
                          : 'border-slate-200 bg-white text-slate-600 dark:border-slate-700 dark:bg-[#111F36] dark:text-slate-300'
                      }`}
                    >
                      {provider.configured ? 'Configurada no servidor' : 'Aguardando Secrets'}
                    </span>
                  </div>

                  <p className="text-[11px] text-[#5A6A85] dark:text-[#9AA8C0] leading-relaxed">
                    {provider.descricao}
                  </p>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      {provider.envVars.map((envName) => (
                        <code
                          key={envName}
                          className="rounded border border-[#D4DCE8] dark:border-[#2A3D5E] bg-white dark:bg-[#111F36] px-1.5 py-0.5 text-[10px] font-mono-num font-bold text-[#0B1F40] dark:text-[#ECC662]"
                        >
                          {envName}
                        </code>
                      ))}
                    </div>

                    <a
                      href={safeHttpsUrl(provider.docsUrl)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-[11px] font-bold text-[#0B1F40] dark:text-[#D4A437] hover:underline"
                    >
                      <span>Obter credenciais</span>
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  </div>

                  {testRes && (
                    <div
                      className={`rounded-lg border px-2.5 py-1.5 text-[11px] ${
                        testRes.status === 'ok'
                          ? 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200'
                          : testRes.status === 'nao_configurada'
                            ? 'border-amber-200 bg-amber-50 text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-200'
                            : 'border-rose-200 bg-rose-50 text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/30 dark:text-rose-200'
                      }`}
                    >
                      {testRes.message}
                    </div>
                  )}
                </div>
              );
            })}

            <p className="md:col-span-2 text-[11px] text-[#5A6A85] dark:text-[#9AA8C0]">
              Por segurança, as credenciais ficam exclusivamente nas{' '}
              <strong>Variáveis de Ambiente / Secrets do servidor</strong> (ou arquivo{' '}
              <code className="font-mono-num font-bold">.env</code> em hospedagem própria) e nunca
              são salvas no navegador. Assim que configuradas, os botões{' '}
              <strong>Baixar via API Oficial</strong> e <strong>Renovar Todas via API</strong> são
              ativados automaticamente.
            </p>
          </div>
        )}
      </div>

      {/* Direct Base Lookup Form Card */}
      <form
        onSubmit={handleLookupBases}
        className="rounded-2xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] p-5 shadow-[0_6px_22px_-16px_rgba(6,17,36,0.22)] space-y-4"
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-[#8C6A12] dark:text-[#ECC662]">
              <ShieldCheck className="h-3.5 w-3.5" />
              <span>Emissão 100% Direta nos Sites Oficiais (RFB, Caixa, TST, SEFAZ, Prefeitura e TJ)</span>
            </div>
            <h3 className="text-base font-extrabold text-[#0B1F40] dark:text-[#F1F3F8] mt-0.5">
              Consultar Bases e Baixar Certidões Oficiais
            </h3>
            <p className="text-xs text-[#4B5A73] dark:text-[#B3BFD3] mt-0.5">
              O sistema <strong>não gera certidões não oficiais</strong>. Informe o{' '}
              <strong>CNPJ</strong>, <strong>CPF</strong> ou{' '}
              <strong>Inscrição Estadual (IE)</strong> e o <strong>Estado (UF)</strong> para abrir
              diretamente os portais oficiais de download (ou baixar via API oficial SERPRO) e
              arquivar o PDF autêntico com leitura automática da validade.
            </p>
          </div>

          <div
            role="group"
            aria-label="Tipo de identificação para consulta"
            className="inline-flex rounded-xl bg-[#F1F3F9] dark:bg-[#0A1526] p-1 border border-[#E0E4EC] dark:border-[#22314D]"
          >
            {SEARCH_KIND_OPTIONS.map((opt) => {
              const isSelected = searchKind === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => handleSwitchKind(opt.id)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer ${
                    isSelected
                      ? 'bg-[#0B1F40] dark:bg-[#D4A437] text-white dark:text-[#1A1305] shadow-xs'
                      : 'text-[#4B5A73] dark:text-[#B3BFD3] hover:text-[#0B1F40] dark:hover:text-white'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
          <div className="md:col-span-3">
            <label
              htmlFor="cert-client-select"
              className="block text-[11px] font-bold uppercase tracking-wide text-[#4B5A73] dark:text-[#B3BFD3] mb-1"
            >
              Empresa cadastrada (opcional)
            </label>
            <select
              id="cert-client-select"
              value={selectedClientId}
              onChange={(e) => handleSelectClient(e.target.value)}
              className="w-full rounded-xl border border-[#D4DCE8] dark:border-[#2A3D5E] bg-[#F8FAFD] dark:bg-[#0C182B] px-3 py-2.5 text-sm text-[#0B1F40] dark:text-[#F1F3F8] focus:border-[#0B1F40] dark:focus:border-[#D4A437] focus:outline-none"
            >
              <option value="">Consulta avulsa (qualquer CNPJ / CPF / IE)</option>
              {activeClients.map((client) => (
                <option key={client.id} value={client.id}>
                  {client.nome}
                  {client.doc ? ` — ${client.doc}` : ''}
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-4">
            <label
              htmlFor="cert-doc-input"
              className="flex items-center justify-between text-[11px] font-bold uppercase tracking-wide text-[#4B5A73] dark:text-[#B3BFD3] mb-1"
            >
              <span>Número do {activeKindMeta.label} *</span>
              {documentValue.trim().length > 0 && (
                <span
                  className={`text-[10px] font-bold ${
                    liveValidation.ok
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-amber-600 dark:text-amber-400'
                  }`}
                >
                  {liveValidation.ok ? 'Válido' : 'Verificando'}
                </span>
              )}
            </label>
            <input
              id="cert-doc-input"
              type="text"
              value={documentValue}
              onChange={(e) => handleDocumentChange(e.target.value)}
              placeholder={activeKindMeta.placeholder}
              className="w-full rounded-xl border border-[#D4DCE8] dark:border-[#2A3D5E] bg-white dark:bg-[#0C182B] px-3 py-2.5 text-sm font-mono-num font-semibold text-[#0B1F40] dark:text-[#F1F3F8] focus:border-[#0B1F40] dark:focus:border-[#D4A437] focus:outline-none"
            />
          </div>

          <div className="md:col-span-3">
            <label
              htmlFor="cert-uf-select"
              className="flex items-center justify-between text-[11px] font-bold uppercase tracking-wide text-[#4B5A73] dark:text-[#B3BFD3] mb-1"
            >
              <span>Estado (UF) {searchKind === 'ie' ? '*' : ''}</span>
              {searchKind === 'ie' && (
                <span className="text-[10px] text-rose-600 dark:text-rose-400 font-bold">
                  Obrigatório
                </span>
              )}
            </label>
            <select
              id="cert-uf-select"
              value={uf}
              onChange={(e) => {
                setLookupError('');
                setUf(e.target.value);
              }}
              className={`w-full rounded-xl border px-3 py-2.5 text-sm bg-white dark:bg-[#0C182B] text-[#0B1F40] dark:text-[#F1F3F8] focus:outline-none ${
                searchKind === 'ie' && !uf
                  ? 'border-amber-400 dark:border-amber-600'
                  : 'border-[#D4DCE8] dark:border-[#2A3D5E] focus:border-[#0B1F40] dark:focus:border-[#D4A437]'
              }`}
            >
              <option value="">{searchKind === 'ie' ? 'Selecione o Estado (UF)...' : 'Automático / UF'}</option>
              {BRAZIL_UF_OPTIONS.map((opt) => (
                <option key={opt.uf} value={opt.uf}>
                  {opt.uf} — {opt.nome}
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-2 flex items-end">
            <button
              type="submit"
              disabled={isLookingUp}
              className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-[#0B1F40] hover:bg-[#132E5C] dark:bg-[#D4A437] dark:hover:bg-[#E0B347] text-white dark:text-[#1A1305] px-4 py-2.5 text-xs font-extrabold transition shadow-sm cursor-pointer disabled:opacity-60"
            >
              {isLookingUp ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>Buscando...</span>
                </>
              ) : (
                <>
                  <Search className="h-4 w-4" />
                  <span>Buscar nas bases</span>
                </>
              )}
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-12 gap-3 pt-1">
          {searchKind === 'cnpj' ? (
            <div className="md:col-span-4">
              <label
                htmlFor="cert-ie-companion"
                className="block text-[11px] font-semibold text-[#5A6A85] dark:text-[#9AA8C0] mb-1"
              >
                Inscrição Estadual complementar (opcional, p/ SEFAZ e SINTEGRA)
              </label>
              <input
                id="cert-ie-companion"
                type="text"
                value={inscricaoEstadual}
                onChange={(e) => setInscricaoEstadual(formatInscricaoEstadual(e.target.value))}
                placeholder="Informe a IE se contribuinte ICMS"
                className="w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F8FAFD] dark:bg-[#0C182B] px-3 py-2 text-xs font-mono-num text-[#0B1F40] dark:text-[#F1F3F8] focus:border-[#0B1F40] dark:focus:border-[#D4A437] focus:outline-none"
              />
            </div>
          ) : (
            <div className="md:col-span-4">
              <label
                htmlFor="cert-holder-name"
                className="block text-[11px] font-semibold text-[#5A6A85] dark:text-[#9AA8C0] mb-1"
              >
                Nome / Razão Social do contribuinte (opcional)
              </label>
              <input
                id="cert-holder-name"
                type="text"
                value={customHolderName}
                onChange={(e) => setCustomHolderName(e.target.value)}
                placeholder="Ex.: Razão social ou nome completo"
                className="w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F8FAFD] dark:bg-[#0C182B] px-3 py-2 text-xs text-[#0B1F40] dark:text-[#F1F3F8] focus:border-[#0B1F40] dark:focus:border-[#D4A437] focus:outline-none"
              />
            </div>
          )}

          <div className="md:col-span-4">
            <label
              htmlFor="cert-municipio-input"
              className="block text-[11px] font-semibold text-[#5A6A85] dark:text-[#9AA8C0] mb-1"
            >
              Município (opcional — preenchido automaticamente pela RFB)
            </label>
            <input
              id="cert-municipio-input"
              type="text"
              value={municipio}
              onChange={(e) => setMunicipio(e.target.value)}
              placeholder="Ex.: São Paulo, Brasília, Belo Horizonte"
              className="w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F8FAFD] dark:bg-[#0C182B] px-3 py-2 text-xs text-[#0B1F40] dark:text-[#F1F3F8] focus:border-[#0B1F40] dark:focus:border-[#D4A437] focus:outline-none"
            />
          </div>

          <div className="md:col-span-4 flex items-end">
            <p className="text-[11px] text-[#5A6A85] dark:text-[#9AA8C0] leading-snug pb-1.5">
              {activeKindMeta.helper}
            </p>
          </div>
        </div>

        {lookupError && (
          <div
            role="alert"
            className="flex items-start gap-2.5 rounded-xl border border-rose-200 dark:border-rose-900/70 bg-rose-50 dark:bg-rose-950/30 px-3.5 py-2.5 text-xs text-rose-800 dark:text-rose-200"
          >
            <AlertCircle className="h-4 w-4 shrink-0 mt-0.5 text-rose-600 dark:text-rose-400" />
            <span>{lookupError}</span>
          </div>
        )}
      </form>

      {/* Lookup Profile & Official Portals Catalog */}
      {profile && (
        <div className="rounded-2xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] p-5 shadow-[0_6px_22px_-16px_rgba(6,17,36,0.22)] space-y-4">
          {/* Taxpayer Registration Summary */}
          <div className="rounded-xl border border-[#DCE3EE] dark:border-[#263859] bg-[#F8FAFD] dark:bg-[#0C182B] p-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  {profile.searchKind === 'cpf' ? (
                    <UserCheck className="h-4 w-4 text-[#0B1F40] dark:text-[#D4A437]" />
                  ) : (
                    <Building2 className="h-4 w-4 text-[#0B1F40] dark:text-[#D4A437]" />
                  )}
                  <h4 className="text-base font-extrabold text-[#0B1F40] dark:text-[#F1F3F8]">
                    {profile.razaoSocial}
                  </h4>
                  <span className="inline-flex items-center rounded-md border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/50 px-2 py-0.5 text-[11px] font-bold text-emerald-800 dark:text-emerald-300">
                    {profile.situacaoCadastral}
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[#4B5A73] dark:text-[#B3BFD3]">
                  <span className="font-mono-num font-bold text-[#0B1F40] dark:text-[#F1F3F8]">
                    {profile.searchKind.toUpperCase()}: {profile.documentoFormatado}
                  </span>
                  {profile.inscricaoEstadual && profile.searchKind !== 'ie' && (
                    <span className="font-mono-num">IE: {profile.inscricaoEstadual}</span>
                  )}
                  {(profile.municipio || profile.uf) && (
                    <span className="inline-flex items-center gap-1">
                      <MapPin className="h-3.5 w-3.5 text-[#8C6A12] dark:text-[#D4A437]" />
                      {[profile.municipio, profile.uf].filter(Boolean).join(' / ')}
                    </span>
                  )}
                  {profile.cnaeCodigo && (
                    <span>
                      CNAE: {profile.cnaeCodigo}
                      {profile.cnaeDescricao ? ` — ${profile.cnaeDescricao}` : ''}
                    </span>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-[#5A6A85] dark:text-[#9AA8C0]">
                  <span>Fonte: {profile.fonteConsulta}</span>
                  {profile.opcaoSimples !== null && profile.opcaoSimples !== undefined && (
                    <span>
                      Simples Nacional:{' '}
                      <strong>{profile.opcaoSimples ? 'Optante' : 'Não optante'}</strong>
                    </span>
                  )}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() =>
                    copyDocumentToClipboard(
                      profile.documentoDigitos,
                      profile.searchKind.toUpperCase(),
                    )
                  }
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#D4DCE8] dark:border-[#2A3D5E] bg-white dark:bg-[#111F36] px-3 py-1.5 text-xs font-bold text-[#0B1F40] dark:text-[#F1F3F8] hover:border-[#0B1F40] cursor-pointer"
                >
                  <Copy className="h-3.5 w-3.5 text-[#8C6A12] dark:text-[#D4A437]" />
                  <span>Copiar {profile.searchKind.toUpperCase()}</span>
                </button>

                <div className="flex items-center gap-1.5">
                  <label
                    htmlFor="cert-result-uf"
                    className="text-[11px] font-bold uppercase text-[#5A6A85] dark:text-[#9AA8C0]"
                  >
                    UF:
                  </label>
                  <select
                    id="cert-result-uf"
                    value={profile.uf}
                    onChange={(e) => handleInlineUfChange(e.target.value)}
                    className="rounded-lg border border-[#D4DCE8] dark:border-[#2A3D5E] bg-white dark:bg-[#111F36] px-2.5 py-1.5 text-xs font-bold text-[#0B1F40] dark:text-[#F1F3F8]"
                  >
                    <option value="">Selecionar UF</option>
                    {BRAZIL_UF_OPTIONS.map((opt) => (
                      <option key={opt.uf} value={opt.uf}>
                        {opt.uf} — {opt.nome}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            </div>

            {profile.avisoBase && (
              <div className="mt-3 rounded-lg border border-amber-200 dark:border-amber-900/60 bg-amber-50/70 dark:bg-amber-950/25 px-3 py-2 text-[11px] text-amber-900 dark:text-amber-200">
                {profile.avisoBase}
              </div>
            )}

            {!profile.uf && profile.catalog.some((c) => c.exigeUf) && (
              <div className="mt-3 flex items-center gap-2 rounded-lg border border-rose-200 dark:border-rose-900/70 bg-rose-50 dark:bg-rose-950/30 px-3 py-2 text-xs text-rose-800 dark:text-rose-200">
                <AlertTriangle className="h-4 w-4 shrink-0" />
                <span>
                  Selecione o <strong>Estado (UF)</strong> acima para carregar os links diretos dos
                  sites oficiais da SEFAZ, SINTEGRA, Tribunal de Justiça e Junta Comercial.
                </span>
              </div>
            )}
          </div>

          {/* Official Workflow Explanation Strip */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E8EDF5] dark:border-[#1E2E4A] pb-3">
            <div>
              <h4 className="text-xs font-extrabold text-[#0B1F40] dark:text-[#F1F3F8]">
                Certidões oficiais exigidas ({profile.catalog.length} documentos)
              </h4>
              <p className="text-[11px] text-[#5A6A85] dark:text-[#9AA8C0]">
                {apiStatus.anyApiConfigured
                  ? 'Clique em Baixar via API Oficial para download automático dos PDFs autênticos, ou abra o Site Oficial quando o órgão exigir validação interativa.'
                  : 'Ao clicar em Baixar no Site Oficial, o número do documento é copiado automaticamente. Após baixar o PDF autêntico, clique em Anexar PDF Oficial para leitura automática da validade.'}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {apiStatus.anyApiConfigured && (
                <button
                  type="button"
                  onClick={handleBatchRenewViaApi}
                  disabled={Boolean(batchApiProgress?.running) || Boolean(downloadingApiId)}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white px-3.5 py-2 text-xs font-extrabold transition shadow-xs cursor-pointer disabled:opacity-60"
                >
                  {batchApiProgress?.running ? (
                    <>
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      <span>
                        Baixando {batchApiProgress.current}/{batchApiProgress.total} (
                        {batchApiProgress.label})...
                      </span>
                    </>
                  ) : (
                    <>
                      <Zap className="h-3.5 w-3.5" />
                      <span>Renovar Todas via API</span>
                    </>
                  )}
                </button>
              )}
            </div>
          </div>

          {/* Official Certificates Grid */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
            {profile.catalog.map((item) => {
              const latestRec = latestOfficialByCertId.get(item.id);
              const isAttached = latestRec?.statusEmissao === 'anexada_oficial';
              const isAwaiting = latestRec?.statusEmissao === 'aguardando_portal';
              const isApiLoading = downloadingApiId === item.id;
              const portalHref = safeHttpsUrl(item.portalUrl);

              return (
                <div
                  key={item.id}
                  className={`rounded-xl border p-3.5 transition ${
                    isAttached
                      ? 'border-emerald-300 dark:border-emerald-800/80 bg-emerald-50/30 dark:bg-emerald-950/15'
                      : 'border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#0F1E36]'
                  }`}
                >
                  <div className="space-y-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span
                        className={`inline-flex items-center rounded border px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide ${ESFERA_STYLE[item.esfera]}`}
                      >
                        {item.esfera}
                      </span>
                      <span className="text-[11px] font-semibold text-[#5A6A85] dark:text-[#9AA8C0]">
                        {item.orgao}
                      </span>
                      {isAttached ? (
                        <span className="ml-auto inline-flex items-center gap-1 rounded border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/50 px-1.5 py-0.5 text-[10px] font-bold text-emerald-800 dark:text-emerald-300">
                          <CheckCircle2 className="h-3 w-3" />
                          <span>PDF Oficial até {formatDate(latestRec.validaAte)}</span>
                        </span>
                      ) : isAwaiting ? (
                        <span className="ml-auto inline-flex items-center gap-1 rounded border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 px-1.5 py-0.5 text-[10px] font-bold text-amber-800 dark:text-amber-300">
                          <Clock className="h-3 w-3" />
                          <span>Aguardando PDF oficial</span>
                        </span>
                      ) : (
                        <span className="ml-auto text-[10px] font-mono-num font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
                          Validade usual: {item.validadeDias}d
                        </span>
                      )}
                    </div>

                    <h5 className="text-xs font-extrabold text-[#0B1F40] dark:text-[#F1F3F8] leading-snug">
                      {item.nome}
                    </h5>

                    <p className="text-[11px] text-[#5A6A85] dark:text-[#9AA8C0] leading-relaxed">
                      {item.descricao}
                    </p>

                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      {isCertSupportedByActiveApi(item) ? (
                        <button
                          type="button"
                          onClick={() => handleDownloadDirectViaOfficialApi(item)}
                          disabled={isApiLoading || Boolean(batchApiProgress?.running)}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white px-2.5 py-1.5 text-[11px] font-bold transition cursor-pointer disabled:opacity-60"
                        >
                          {isApiLoading ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <Zap className="h-3.5 w-3.5" />
                          )}
                          <span>Baixar via API Oficial</span>
                        </button>
                      ) : (
                        item.apiProviders &&
                        item.apiProviders.length > 0 && (
                          <button
                            type="button"
                            onClick={() => handleDownloadDirectViaOfficialApi(item)}
                            disabled={isApiLoading}
                            title="Requer credenciais da API configuradas no servidor"
                            className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 dark:border-emerald-900/70 bg-emerald-50/60 dark:bg-emerald-950/25 px-2.5 py-1.5 text-[11px] font-bold text-emerald-800 dark:text-emerald-300 hover:bg-emerald-100/70 transition cursor-pointer"
                          >
                            {isApiLoading ? (
                              <Loader2 className="h-3 w-3 animate-spin" />
                            ) : (
                              <Zap className="h-3 w-3" />
                            )}
                            <span>
                              API (
                              {item.apiProviders
                                .map((p) => (p === 'serpro' ? 'SERPRO' : 'Infosimples'))
                                .join('/')}
                              )
                            </span>
                          </button>
                        )
                      )}

                      <a
                        href={portalHref}
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={() => handleOpenOfficialPortal(item)}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-[#0B1F40] hover:bg-[#132E5C] dark:bg-[#D4A437] dark:hover:bg-[#E0B347] text-white dark:text-[#1A1305] px-3 py-1.5 text-[11px] font-bold transition"
                      >
                        <ExternalLink className="h-3.5 w-3.5" />
                        <span>Baixar no Site Oficial</span>
                      </a>

                      <button
                        type="button"
                        onClick={() => openAttachOfficialPdfPicker({ mode: 'catalog', item })}
                        disabled={isReadingPdf}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-[#D4DCE8] dark:border-[#2A3D5E] bg-white dark:bg-[#0C182B] px-2.5 py-1.5 text-[11px] font-bold text-[#0B1F40] dark:text-[#E2E8F0] hover:border-[#0B1F40] dark:hover:border-[#D4A437] transition cursor-pointer disabled:opacity-60"
                      >
                        {isReadingPdf &&
                        attachingTarget?.mode === 'catalog' &&
                        attachingTarget.item.id === item.id ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Upload className="h-3.5 w-3.5" />
                        )}
                        <span>{isAttached ? 'Substituir PDF Oficial' : 'Anexar PDF Oficial'}</span>
                      </button>

                      {isAttached && latestRec && (
                        <button
                          type="button"
                          onClick={() => handlePreviewOfficialRecord(latestRec)}
                          className="inline-flex items-center gap-1 rounded-lg border border-emerald-300 dark:border-emerald-800 bg-white dark:bg-[#0C182B] px-2.5 py-1.5 text-[11px] font-bold text-emerald-800 dark:text-emerald-300 hover:bg-emerald-50 cursor-pointer"
                        >
                          <Eye className="h-3.5 w-3.5" />
                          <span>Abrir PDF</span>
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Persistent Official Certificates History & Validity Control */}
      <div className="rounded-2xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] p-5 shadow-[0_6px_22px_-16px_rgba(6,17,36,0.22)] space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-extrabold text-[#0B1F40] dark:text-[#F1F3F8]">
              Certidões Oficiais Arquivadas e Controle de Validade
            </h3>
            <p className="text-xs text-[#4B5A73] dark:text-[#B3BFD3]">
              Apenas PDFs autênticos baixados dos portais oficiais dos órgãos ficam disponíveis para
              visualização, download e envio à Área do Cliente.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="h-3.5 w-3.5 text-[#7A8AA3] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={historySearch}
                onChange={(e) => setHistorySearch(e.target.value)}
                placeholder="Buscar empresa, certidão, UF..."
                className="rounded-xl border border-[#D4DCE8] dark:border-[#2A3D5E] bg-[#F8FAFD] dark:bg-[#0C182B] pl-8 pr-3 py-1.5 text-xs text-[#0B1F40] dark:text-[#F1F3F8] focus:border-[#0B1F40] dark:focus:border-[#D4A437] focus:outline-none w-56"
              />
            </div>

            <div className="inline-flex rounded-xl bg-[#F1F3F9] dark:bg-[#0A1526] p-0.5 border border-[#E0E4EC] dark:border-[#22314D]">
              {(
                [
                  { id: 'todas', label: 'Todas' },
                  { id: 'oficial', label: 'PDF Oficial' },
                  { id: 'aguardando', label: 'Aguardando' },
                  { id: 'vencendo', label: 'Vencendo' },
                  { id: 'vencida', label: 'Vencidas' },
                ] as Array<{ id: HistoryStatusFilter; label: string }>
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setHistoryFilter(f.id)}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition cursor-pointer ${
                    historyFilter === f.id
                      ? 'bg-[#0B1F40] dark:bg-[#D4A437] text-white dark:text-[#1A1305]'
                      : 'text-[#4B5A73] dark:text-[#B3BFD3] hover:text-[#0B1F40] dark:hover:text-white'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {filteredHistory.length === 0 ? (
          <div className="rounded-xl border border-dashed border-[#D4DCE8] dark:border-[#2A3D5E] p-8 text-center">
            <ShieldCheck className="h-8 w-8 mx-auto text-[#94A3B8] mb-2" />
            <p className="text-sm font-bold text-[#0B1F40] dark:text-[#F1F3F8]">
              Nenhuma certidão oficial registrada ainda
            </p>
            <p className="text-xs text-[#5A6A85] dark:text-[#9AA8C0] mt-1">
              Consulte um CNPJ, CPF ou Inscrição Estadual acima, clique em{' '}
              <strong>Baixar no Site Oficial</strong> e anexe o PDF oficial baixado do órgão.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#E0E4EC] dark:border-[#22314D] text-[11px] uppercase tracking-wider text-[#5A6A85] dark:text-[#9AA8C0]">
                  <th className="py-2.5 pr-3 font-bold">Certidão / Órgão Oficial</th>
                  <th className="py-2.5 px-3 font-bold">Empresa / Documento</th>
                  <th className="py-2.5 px-3 font-bold">Autenticidade / Controle</th>
                  <th className="py-2.5 px-3 font-bold">Validade</th>
                  <th className="py-2.5 pl-3 font-bold text-right">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EDF1F7] dark:divide-[#1C2C47] text-xs">
                {filteredHistory.map((rec) => {
                  const isOfficialAttached = rec.statusEmissao === 'anexada_oficial' && Boolean(rec.aid);
                  const exp = computeCertidaoExpirationStatus(rec.validaAte, currentTodayIso);
                  const expBadgeClass =
                    exp.status === 'vigente'
                      ? 'bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-900'
                      : exp.status === 'vencendo'
                        ? 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-900'
                        : 'bg-rose-50 text-rose-800 border-rose-200 dark:bg-rose-950/40 dark:text-rose-300 dark:border-rose-900';

                  return (
                    <tr
                      key={rec.id}
                      className="hover:bg-[#F8FAFD] dark:hover:bg-[#0D1A2E]/70 transition"
                    >
                      <td className="py-3 pr-3 align-top">
                        <div className="font-bold text-[#0B1F40] dark:text-[#F1F3F8]">
                          {rec.certidaoNome}
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5 mt-1">
                          <span
                            className={`inline-flex items-center rounded border px-1.5 py-0.5 text-[10px] font-bold ${ESFERA_STYLE[rec.esfera]}`}
                          >
                            {rec.esfera}
                          </span>
                          <span className="text-[11px] text-[#5A6A85] dark:text-[#9AA8C0]">
                            {rec.orgao}
                          </span>
                        </div>
                      </td>

                      <td className="py-3 px-3 align-top">
                        <div className="font-bold text-[#0B1F40] dark:text-[#F1F3F8]">
                          {rec.clientName}
                        </div>
                        <div className="text-[11px] font-mono-num text-[#5A6A85] dark:text-[#9AA8C0] mt-0.5">
                          {rec.searchKind.toUpperCase()}: {rec.documento}
                          {rec.uf ? ` · ${rec.uf}` : ''}
                        </div>
                      </td>

                      <td className="py-3 px-3 align-top whitespace-nowrap">
                        {isOfficialAttached ? (
                          <span className="inline-flex items-center gap-1 rounded border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 px-2 py-0.5 text-[10px] font-bold text-emerald-800 dark:text-emerald-300">
                            <FileCheck2 className="h-3 w-3" />
                            <span>PDF Oficial Anexado</span>
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 rounded border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 px-2 py-0.5 text-[10px] font-bold text-amber-800 dark:text-amber-300">
                            <Clock className="h-3 w-3" />
                            <span>Aguardando PDF Oficial</span>
                          </span>
                        )}
                        <div className="font-mono-num text-[11px] font-bold text-[#0B1F40] dark:text-[#F1F3F8] mt-1">
                          {rec.codigoVerificacao}
                        </div>
                        <div className="text-[10px] text-[#5A6A85] dark:text-[#9AA8C0]">
                          Emissão: {formatDate(rec.emitidaEm)}
                        </div>
                      </td>

                      <td className="py-3 px-3 align-top whitespace-nowrap">
                        {isOfficialAttached ? (
                          <>
                            <span
                              className={`inline-flex items-center rounded border px-2 py-0.5 text-[11px] font-bold ${expBadgeClass}`}
                            >
                              {exp.label}
                            </span>
                            <div className="text-[11px] font-mono-num text-[#5A6A85] dark:text-[#9AA8C0] mt-1">
                              Até {formatDate(rec.validaAte)}
                            </div>
                          </>
                        ) : (
                          <span className="text-[11px] text-[#5A6A85] dark:text-[#9AA8C0]">
                            Lida ao anexar PDF
                          </span>
                        )}
                      </td>

                      <td className="py-3 pl-3 align-top">
                        <div className="flex flex-wrap items-center justify-end gap-1.5">
                          {isOfficialAttached ? (
                            <>
                              <button
                                type="button"
                                onClick={() => handlePreviewOfficialRecord(rec)}
                                title="Abrir PDF Oficial"
                                className="inline-flex items-center gap-1 rounded-lg border border-[#D4DCE8] dark:border-[#2A3D5E] bg-white dark:bg-[#0C182B] px-2 py-1 text-[11px] font-bold text-[#0B1F40] dark:text-[#F1F3F8] hover:border-[#0B1F40] cursor-pointer"
                              >
                                <Eye className="h-3.5 w-3.5" />
                                <span>Abrir</span>
                              </button>

                              <button
                                type="button"
                                onClick={() => handleDownloadOfficialRecord(rec)}
                                title="Baixar PDF Oficial"
                                className="inline-flex items-center gap-1 rounded-lg border border-[#D4DCE8] dark:border-[#2A3D5E] bg-white dark:bg-[#0C182B] px-2 py-1 text-[11px] font-bold text-[#0B1F40] dark:text-[#F1F3F8] hover:border-[#0B1F40] cursor-pointer"
                              >
                                <Download className="h-3.5 w-3.5" />
                                <span>PDF</span>
                              </button>

                              {canSendToClientArea && (
                                <button
                                  type="button"
                                  onClick={() => handleSendOfficialRecordToClientArea(rec)}
                                  title="Enviar PDF Oficial para Área do Cliente"
                                  className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-bold cursor-pointer ${
                                    rec.docAreaClienteId
                                      ? 'border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300'
                                      : 'border-[#D4DCE8] dark:border-[#2A3D5E] bg-white dark:bg-[#0C182B] text-[#0B1F40] dark:text-[#F1F3F8] hover:border-[#0B1F40]'
                                  }`}
                                >
                                  <FolderPlus className="h-3.5 w-3.5" />
                                  <span>{rec.docAreaClienteId ? 'Enviada' : 'Área Cliente'}</span>
                                </button>
                              )}
                            </>
                          ) : (
                            <button
                              type="button"
                              onClick={() =>
                                openAttachOfficialPdfPicker({ mode: 'record', record: rec })
                              }
                              className="inline-flex items-center gap-1 rounded-lg bg-[#0B1F40] hover:bg-[#132E5C] dark:bg-[#D4A437] dark:hover:bg-[#E0B347] text-white dark:text-[#1A1305] px-2.5 py-1 text-[11px] font-bold cursor-pointer"
                            >
                              <Upload className="h-3.5 w-3.5" />
                              <span>Anexar PDF Oficial</span>
                            </button>
                          )}

                          <a
                            href={safeHttpsUrl(rec.portalUrl)}
                            target="_blank"
                            rel="noopener noreferrer"
                            onClick={() =>
                              void copyDocumentToClipboard(
                                onlyDigits(rec.documento),
                                rec.searchKind.toUpperCase(),
                              )
                            }
                            title="Abrir site oficial do órgão para renovar"
                            className="inline-flex items-center gap-1 rounded-lg border border-[#D4DCE8] dark:border-[#2A3D5E] bg-white dark:bg-[#0C182B] px-2 py-1 text-[11px] font-bold text-[#0B1F40] dark:text-[#F1F3F8] hover:border-[#0B1F40]"
                          >
                            <ExternalLink className="h-3 w-3" />
                            <span>Site Oficial</span>
                          </a>

                          {canDelete && (
                            <button
                              type="button"
                              onClick={() => handleDeleteRecord(rec)}
                              title="Excluir registro"
                              className="inline-flex items-center justify-center rounded-lg border border-rose-200 dark:border-rose-900/70 bg-white dark:bg-[#0C182B] p-1.5 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 cursor-pointer"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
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
        )}
      </div>
    </div>
  );
}
