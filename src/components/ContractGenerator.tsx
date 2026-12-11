import { useMemo, useState } from 'react';
import {
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  Eye,
  FileSignature,
  FileText,
  Plus,
  Send,
  Trash2,
} from 'lucide-react';
import {
  AppState,
  ContractAlterationOption,
  ContractGeneratorFormData,
  ContractPartnerInput,
  ContractTemplateType,
  GeneratedContractRecord,
  GeneratedContractStatus,
  HostedA1CertificateMeta,
  StructuredAddress,
} from '../types/apex';
import {
  createEmptyAddress,
  formatCityUf,
  formatStructuredAddress,
  hasStructuredAddressData,
  normalizeStructuredAddress,
  resolveAddressForEdit,
} from '../utils/address';
import {
  formatAccountantCredential,
  resolveDocumentAccountant,
} from '../utils/accountants';
import {
  formatCnpj,
  formatCpf,
  formatCpfOrCnpj,
} from '../utils/brDocuments';
import {
  generateContractDocBlob,
  generateContractPdf,
} from '../utils/contractGeneratorPdf';
import {
  buildContractDocument,
  CONTRACT_ALTERATION_OPTIONS,
  CONTRACT_TEMPLATES,
  createDefaultContractFormData,
  createEmptyPartner,
  getContractTemplateMeta,
  getDefaultAlterationsForTemplate,
  resolveSelectedAlterations,
} from '../utils/contractTemplates';
import { buildWhatsAppUrl } from '../utils/finance';
import { formatDate, todayIso, uid } from '../utils/format';
import { ClientDriveSyncHandler } from '../utils/googleDrive';
import {
  buildClientPortalLink,
  buildPortalInviteMessage,
  getClientPortalToken,
} from '../utils/portalAccess';
import {
  buildSignatureAuditDocumentItem,
  completeDigitalSignatureRecord,
  createDigitalSignatureRequest,
  formatSignatureTimestampBr,
} from '../utils/digitalSignature';
import { generateDigitalSignatureAuditPdf } from '../utils/digitalSignaturePdf';
import { blobToUint8Array } from '../utils/pdfSignatureStamp';
import { storeUploadedBlob, triggerDownload } from '../utils/storage';
import { AddressFields } from './AddressFields';
import {
  CompleteSignatureModal,
  RequestSignatureModal,
  SignatureAuditDetailModal,
  SignatureContractContext,
} from './ContractDigitalSignatureModals';
import {
  DocumentSignatureCompletionPayload,
  DocumentSignerModal,
  DocumentSignerTarget,
} from './DocumentSignerModal';
import {
  applyDocumentFinalizationSignatures,
  DocumentSigningSelection,
} from '../utils/documentSignaturePipeline';
import { useSigningUser } from '../contexts/SigningUserContext';
import { resolveDocumentManualSignature } from '../utils/userManualSignature';
import { persistA3PlacementInState } from '../utils/a3PlacementCoords';
import { buildPdfPreviewTarget } from '../utils/confirmDelete';
import { DocumentSigningOptionsPanel } from './DocumentSigningOptionsPanel';
import { PreviewTarget } from './FilePreviewModal';
import { ConfirmDeleteModal } from './Modal';
import { StatusLabel } from './StatusBadge';
import { VoiceFormButton } from './VoiceFormButton';
import type { VoiceAppliedResult, VoiceFormContext } from '../types/voiceForm';
import { buildClientEntityRecords } from '../utils/voiceFormEngine';

interface ContractGeneratorProps {
  state: AppState;
  canDelete: boolean;
  onUpdateState: (updater: (prev: AppState) => AppState, auditAction?: string) => void;
  onPreviewFile?: (target: PreviewTarget) => void;
  onNotify: (msg: string, isOk?: boolean) => void;
  onSyncFileToClientDrive?: ClientDriveSyncHandler;
}

const CONTRACT_STATUS_MAP: Record<
  GeneratedContractStatus,
  { tone: 'neutral' | 'warning' | 'success'; label: string }
> = {
  rascunho: { tone: 'neutral', label: 'Rascunho' },
  aguardando_assinatura: { tone: 'warning', label: 'P/ assinatura' },
  assinado: { tone: 'success', label: 'Assinado' },
};

type TemplateFilterGroup = 'todos' | 'societario' | 'alteracoes' | 'servicos' | 'legal';

const TEMPLATE_GROUPS: Array<{ id: TemplateFilterGroup; label: string }> = [
  { id: 'todos', label: 'Todos (18)' },
  { id: 'societario', label: 'Abertura, Transformação & Sócios' },
  { id: 'alteracoes', label: 'Alterações & Filiais' },
  { id: 'servicos', label: 'Serviços & Parcerias B2B' },
  { id: 'legal', label: 'Locação, Dívida, NDA & Procuração' },
];

const getTemplateGroup = (id: ContractTemplateType): TemplateFilterGroup => {
  if (
    id === 'constituicao' ||
    id === 'transformacao_ei_ltda' ||
    id === 'transformacao_ltda_ei' ||
    id === 'cessao_quotas' ||
    id === 'acordo_socios' ||
    id === 'distrato_social'
  ) {
    return 'societario';
  }
  if (
    id === 'alteracao_contratual_completa' ||
    id === 'alteracao_endereco' ||
    id === 'capital_social' ||
    id === 'socios' ||
    id === 'abertura_filial'
  ) {
    return 'alteracoes';
  }
  if (
    id === 'prestacao_servicos_contabeis' ||
    id === 'prestacao_servicos_geral' ||
    id === 'parceria_comercial'
  ) {
    return 'servicos';
  }
  return 'legal';
};

export function ContractGenerator({
  state,
  canDelete,
  onUpdateState,
  onPreviewFile,
  onNotify,
  onSyncFileToClientDrive,
}: ContractGeneratorProps) {
  const today = todayIso();
  const {
    currentUser: signingUser,
    isInternalOfficeUser,
    onRecordDocumentSigningAudit,
  } = useSigningUser();
  const initialClient = state.c[0];
  const initialAccountant = resolveDocumentAccountant(state);

  const [formData, setFormData] = useState<ContractGeneratorFormData>(() =>
    createDefaultContractFormData(
      'constituicao',
      initialClient,
      initialAccountant,
      state.config.prest,
    ),
  );
  const [atualAddr, setAtualAddr] = useState<StructuredAddress>(() =>
    resolveAddressForEdit(initialClient?.enderecoDetalhado, initialClient?.end),
  );
  const [anteriorAddr, setAnteriorAddr] = useState<StructuredAddress>(() =>
    resolveAddressForEdit(initialClient?.enderecoDetalhado, initialClient?.end),
  );
  const [novoAddr, setNovoAddr] = useState<StructuredAddress>(createEmptyAddress);
  const [filialAddr, setFilialAddr] = useState<StructuredAddress>(createEmptyAddress);
  const [titularAddr, setTitularAddr] = useState<StructuredAddress>(() =>
    resolveAddressForEdit(initialClient?.enderecoDetalhado, initialClient?.end),
  );
  const [prestadoraAddr, setPrestadoraAddr] = useState<StructuredAddress>(() =>
    resolveAddressForEdit(state.config.prest.enderecoDetalhado, state.config.prest.endereco),
  );
  const [contraparteAddr, setContraparteAddr] = useState<StructuredAddress>(createEmptyAddress);
  const [imovelAddr, setImovelAddr] = useState<StructuredAddress>(createEmptyAddress);
  const [editingRecordId, setEditingRecordId] = useState<string | null>(null);
  const [customContractNum, setCustomContractNum] = useState('');
  const [busyAction, setBusyAction] = useState<'pdf' | 'doc' | 'send' | null>(null);

  // Filters on templates & saved history
  const [templateGroup, setTemplateGroup] = useState<TemplateFilterGroup>('todos');
  const [histFilterTemplate, setHistFilterTemplate] = useState<string>('');
  const [histSearch, setHistSearch] = useState('');

  // Digital signature modals (request, complete with IP/timestamp, A1/A3 certificate signing, view audit)
  const [requestSigTarget, setRequestSigTarget] = useState<GeneratedContractRecord | null>(null);
  const [signModalTarget, setSignModalTarget] = useState<GeneratedContractRecord | null>(null);
  const [certSignModal, setCertSignModal] = useState<{
    open: boolean;
    record: GeneratedContractRecord | null;
    target: DocumentSignerTarget | null;
  }>({ open: false, record: null, target: null });
  const [auditModalTarget, setAuditModalTarget] = useState<GeneratedContractRecord | null>(null);
  const [sigBusy, setSigBusy] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<{ label: string; onConfirm: () => void } | null>(null);
  const [hostedCerts, setHostedCerts] = useState<HostedA1CertificateMeta[]>([]);
  const [signingSelection, setSigningSelection] = useState<DocumentSigningSelection>({
    useManualSignature: false,
    useDigitalCertificate: false,
    certificateId: '',
  });

  const selectedClient = state.c.find((c) => c.id === formData.clientId);
  const resolvedAccountant = resolveDocumentAccountant(state, formData.accountantId);

  const nextNumberPreview = useMemo(() => {
    if (customContractNum.trim()) return customContractNum.trim();
    const seq = (state.generatedContracts || []).length + 1;
    const prefix = formData.template.slice(0, 3).toUpperCase();
    return `CT-${today.slice(0, 4)}-${String(seq).padStart(3, '0')}-${prefix}`;
  }, [customContractNum, formData.template, state.generatedContracts, today]);

  const builtDoc = useMemo(
    () =>
      buildContractDocument(
        formData,
        resolvedAccountant,
        state.config.prest,
        nextNumberPreview,
      ),
    [formData, resolvedAccountant, state.config.prest, nextNumberPreview],
  );

  const activeClientPortalToken = selectedClient
    ? getClientPortalToken(selectedClient, state.portalRequests || [])
    : undefined;
  const clientPortalReady = Boolean(selectedClient && selectedClient.st !== 'inativo' && selectedClient.pt?.on);
  const clientPortalUrl =
    clientPortalReady && selectedClient && typeof window !== 'undefined'
      ? buildClientPortalLink(window.location.origin, selectedClient.id, activeClientPortalToken)
      : '';

  const handleAtualAddrChange = (next: StructuredAddress) => {
    setAtualAddr(next);
    const formatted = hasStructuredAddressData(next)
      ? formatStructuredAddress(normalizeStructuredAddress(next))
      : '';
    const cityUf = formatCityUf(next);
    setFormData((prev) => ({
      ...prev,
      enderecoAtual: formatted,
      ...(cityUf ? { cidadeForo: cityUf } : {}),
    }));
  };

  const handleNovoAddrChange = (next: StructuredAddress) => {
    setNovoAddr(next);
    const formatted = hasStructuredAddressData(next)
      ? formatStructuredAddress(normalizeStructuredAddress(next))
      : '';
    setFormData((prev) => ({ ...prev, novoEndereco: formatted }));
  };

  const handleFilialAddrChange = (next: StructuredAddress) => {
    setFilialAddr(next);
    const formatted = hasStructuredAddressData(next)
      ? formatStructuredAddress(normalizeStructuredAddress(next))
      : '';
    setFormData((prev) => ({ ...prev, filialEndereco: formatted }));
  };

  const handleAnteriorAddrChange = (next: StructuredAddress) => {
    setAnteriorAddr(next);
    const formatted = hasStructuredAddressData(next)
      ? formatStructuredAddress(normalizeStructuredAddress(next))
      : '';
    setFormData((prev) => ({ ...prev, enderecoAnterior: formatted }));
  };

  const handleTitularAddrChange = (next: StructuredAddress) => {
    setTitularAddr(next);
    const formatted = hasStructuredAddressData(next)
      ? formatStructuredAddress(normalizeStructuredAddress(next))
      : '';
    setFormData((prev) => ({ ...prev, titularEndereco: formatted }));
  };

  const handlePrestadoraAddrChange = (next: StructuredAddress) => {
    setPrestadoraAddr(next);
    const formatted = hasStructuredAddressData(next)
      ? formatStructuredAddress(normalizeStructuredAddress(next))
      : '';
    setFormData((prev) => ({ ...prev, prestadoraEndereco: formatted }));
  };

  const handleContraparteAddrChange = (next: StructuredAddress) => {
    setContraparteAddr(next);
    const formatted = hasStructuredAddressData(next)
      ? formatStructuredAddress(normalizeStructuredAddress(next))
      : '';
    setFormData((prev) => ({ ...prev, contraparteEndereco: formatted }));
  };

  const handleImovelAddrChange = (next: StructuredAddress) => {
    setImovelAddr(next);
    const formatted = hasStructuredAddressData(next)
      ? formatStructuredAddress(normalizeStructuredAddress(next))
      : '';
    setFormData((prev) => ({ ...prev, imovelEndereco: formatted }));
  };

  const handleSelectTemplate = (template: ContractTemplateType) => {
    setEditingRecordId(null);
    setCustomContractNum('');
    const client = state.c.find((c) => c.id === formData.clientId) || state.c[0];
    const acc = resolveDocumentAccountant(state, formData.accountantId);
    const nextData = createDefaultContractFormData(template, client, acc, state.config.prest);
    if (template === 'prestacao_servicos_contabeis' && client) {
      const activeContract = state.m.find(
        (c) => c.cli === client.id && (!c.fim || c.fim >= today),
      );
      if (activeContract) {
        nextData.honorariosMensais = activeContract.valor;
        nextData.diaVencimentoHonorarios = activeContract.dia;
      }
    }
    setFormData(nextData);
    const resolvedClientAddr = resolveAddressForEdit(
      client?.enderecoDetalhado,
      nextData.enderecoAtual || client?.end,
    );
    setAtualAddr(resolvedClientAddr);
    setAnteriorAddr(resolvedClientAddr);
    setTitularAddr(resolvedClientAddr);
    setPrestadoraAddr(
      resolveAddressForEdit(
        state.config.prest.enderecoDetalhado,
        nextData.prestadoraEndereco || state.config.prest.endereco,
      ),
    );
    setNovoAddr(createEmptyAddress());
    setFilialAddr(createEmptyAddress());
    setContraparteAddr(createEmptyAddress());
    setImovelAddr(createEmptyAddress());
  };

  const handleClientChange = (nextClientId: string) => {
    const cli = state.c.find((c) => c.id === nextClientId);
    const activeContract = cli
      ? state.m.find((c) => c.cli === cli.id && (!c.fim || c.fim >= today))
      : undefined;
    const resolvedAtual = resolveAddressForEdit(cli?.enderecoDetalhado, cli?.end);
    setAtualAddr(resolvedAtual);
    setAnteriorAddr(resolvedAtual);
    setTitularAddr(resolvedAtual);
    setFormData((prev) => ({
      ...prev,
      clientId: nextClientId,
      razaoSocial: cli?.nome || prev.razaoSocial,
      nomeFantasia: cli?.nome || prev.nomeFantasia,
      cnpj: cli?.doc || prev.cnpj,
      enderecoAtual:
        cli?.end ||
        (hasStructuredAddressData(resolvedAtual) ? formatStructuredAddress(resolvedAtual) : prev.enderecoAtual),
      enderecoAnterior: cli?.end || prev.enderecoAnterior,
      titularEndereco: cli?.end || prev.titularEndereco,
      cidadeForo: formatCityUf(cli?.enderecoDetalhado, prev.cidadeForo),
      honorariosMensais: activeContract ? activeContract.valor : prev.honorariosMensais,
      diaVencimentoHonorarios: activeContract ? activeContract.dia : prev.diaVencimentoHonorarios,
      novaRazaoSocial:
        prev.template === 'transformacao_ei_ltda' && cli?.nome
          ? `${cli.nome.replace(/\bEI\b|\bME\b/gi, '').trim()} LTDA`
          : prev.template === 'transformacao_ltda_ei' && cli?.nome
            ? `${cli.nome.replace(/\bLTDA\b/gi, '').trim()} EI`
            : prev.novaRazaoSocial,
    }));
  };

  const voiceContext = useMemo<VoiceFormContext>(
    () => ({
      moduleId: 'contrato',
      moduleTitle: 'Gerador de Contratos',
      operationLabel: editingRecordId
        ? 'Edição de contrato'
        : `Criação de contrato (${getContractTemplateMeta(formData.template).shortLabel})`,
      purpose: 'Configurar e preencher dados de contratos societários, prestação de serviços, locação, confissão de dívida, NDA ou procuração.',
      todayIso: today,
      fields: [
        {
          key: 'template',
          label: 'Modelo de contrato',
          type: 'select',
          options: CONTRACT_TEMPLATES.map((t) => ({
            value: t.id,
            label: `${t.label} (${t.shortLabel})`,
          })),
        },
        {
          key: 'clientId',
          label: 'Empresa cliente cadastrada',
          type: 'entity_ref',
          entityGroup: 'clients',
        },
        {
          key: 'razaoSocial',
          label: 'Razão Social',
          type: 'text',
          required: true,
        },
        {
          key: 'nomeFantasia',
          label: 'Nome Fantasia',
          type: 'text',
        },
        {
          key: 'cnpj',
          label: 'CNPJ ou CPF',
          type: 'cpf_cnpj',
        },
        {
          key: 'objetoSocial',
          label: 'Objeto Social / Escopo',
          type: 'textarea',
        },
        {
          key: 'capitalAtual',
          label: 'Capital Social (R$)',
          type: 'currency',
        },
        {
          key: 'capitalNovo',
          label: 'Novo Capital Social (R$)',
          type: 'currency',
        },
        {
          key: 'cidadeForo',
          label: 'Cidade / Foro',
          type: 'text',
        },
        {
          key: 'dataDocumento',
          label: 'Data do contrato',
          type: 'date',
        },
        {
          key: 'honorariosMensais',
          label: 'Honorários mensais (R$)',
          type: 'currency',
        },
        {
          key: 'diaVencimentoHonorarios',
          label: 'Dia de vencimento',
          type: 'number',
        },
        {
          key: 'vigenciaContrato',
          label: 'Vigência do contrato',
          type: 'text',
        },
        {
          key: 'contraparteNome',
          label: 'Nome da contraparte / contratante',
          type: 'text',
        },
        {
          key: 'contraparteDoc',
          label: 'CPF/CNPJ da contraparte',
          type: 'cpf_cnpj',
        },
        {
          key: 'valorTotalOuMensal',
          label: 'Valor do contrato (R$)',
          type: 'currency',
        },
        {
          key: 'formaPagamentoGeral',
          label: 'Forma de pagamento',
          type: 'text',
        },
        {
          key: 'observacoesAdicionais',
          label: 'Cláusulas ou observações adicionais',
          type: 'textarea',
        },
      ],
      currentValues: {
        template: formData.template,
        clientId: formData.clientId,
        razaoSocial: formData.razaoSocial,
        nomeFantasia: formData.nomeFantasia,
        cnpj: formData.cnpj,
        objetoSocial: formData.objetoSocial,
        capitalAtual: formData.capitalAtual,
        capitalNovo: formData.capitalNovo,
        cidadeForo: formData.cidadeForo,
        dataDocumento: formData.dataDocumento,
        honorariosMensais: formData.honorariosMensais ?? '',
        diaVencimentoHonorarios: formData.diaVencimentoHonorarios ?? '',
        vigenciaContrato: formData.vigenciaContrato || '',
        contraparteNome: formData.contraparteNome || '',
        contraparteDoc: formData.contraparteDoc || '',
        valorTotalOuMensal: formData.valorTotalOuMensal ?? '',
        formaPagamentoGeral: formData.formaPagamentoGeral || '',
        observacoesAdicionais: formData.observacoesAdicionais,
      },
      entities: {
        clients: buildClientEntityRecords(state.c),
      },
    }),
    [editingRecordId, formData, today, state.c],
  );

  const handleApplyVoiceValues = (result: VoiceAppliedResult) => {
    const v = result.nextValues;
    const applied = new Set(result.appliedKeys);

    if (applied.has('template') && v.template && String(v.template) !== formData.template) {
      handleSelectTemplate(String(v.template) as ContractTemplateType);
    }
    if (applied.has('clientId') && v.clientId && String(v.clientId) !== formData.clientId) {
      handleClientChange(String(v.clientId));
    }

    setFormData((prev) => {
      const next = { ...prev };
      if (applied.has('razaoSocial')) next.razaoSocial = String(v.razaoSocial || '');
      if (applied.has('nomeFantasia')) next.nomeFantasia = String(v.nomeFantasia || '');
      if (applied.has('cnpj')) {
        const doc = String(v.cnpj || '');
        next.cnpj = doc ? formatCpfOrCnpj(doc) : '';
      }
      if (applied.has('objetoSocial')) next.objetoSocial = String(v.objetoSocial || '');
      if (applied.has('capitalAtual')) {
        const n = Number(v.capitalAtual);
        if (Number.isFinite(n)) next.capitalAtual = n;
      }
      if (applied.has('capitalNovo')) {
        const n = Number(v.capitalNovo);
        if (Number.isFinite(n)) next.capitalNovo = n;
      }
      if (applied.has('cidadeForo')) next.cidadeForo = String(v.cidadeForo || '');
      if (applied.has('dataDocumento') && v.dataDocumento) {
        next.dataDocumento = String(v.dataDocumento);
      }
      if (applied.has('honorariosMensais')) {
        const n = Number(v.honorariosMensais);
        if (Number.isFinite(n)) next.honorariosMensais = n;
      }
      if (applied.has('diaVencimentoHonorarios')) {
        const n = Number(v.diaVencimentoHonorarios);
        if (Number.isFinite(n)) {
          next.diaVencimentoHonorarios = Math.max(1, Math.min(31, Math.round(n)));
        }
      }
      if (applied.has('vigenciaContrato')) next.vigenciaContrato = String(v.vigenciaContrato || '');
      if (applied.has('contraparteNome')) next.contraparteNome = String(v.contraparteNome || '');
      if (applied.has('contraparteDoc')) {
        const doc = String(v.contraparteDoc || '');
        next.contraparteDoc = doc ? formatCpfOrCnpj(doc) : '';
      }
      if (applied.has('valorTotalOuMensal')) {
        const n = Number(v.valorTotalOuMensal);
        if (Number.isFinite(n)) next.valorTotalOuMensal = n;
      }
      if (applied.has('formaPagamentoGeral')) {
        next.formaPagamentoGeral = String(v.formaPagamentoGeral || '');
      }
      if (applied.has('observacoesAdicionais')) {
        next.observacoesAdicionais = String(v.observacoesAdicionais || '');
      }
      return next;
    });
  };

  const updatePartner = (id: string, patch: Partial<ContractPartnerInput>) => {
    setFormData((prev) => ({
      ...prev,
      socios: prev.socios.map((s) => (s.id === id ? { ...s, ...patch } : s)),
    }));
  };

  const handleAddPartner = () => {
    setFormData((prev) => ({
      ...prev,
      socios: [
        ...prev.socios,
        createEmptyPartner({
          acao: prev.template === 'socios' ? 'ingressante' : 'remanescente',
          administrador: false,
          percentual: 0,
          quotas: 0,
          valorQuotas: 0,
        }),
      ],
    }));
  };

  const handleRemovePartner = (id: string) => {
    setFormData((prev) => {
      if (prev.socios.length <= 1) return prev;
      return { ...prev, socios: prev.socios.filter((s) => s.id !== id) };
    });
  };

  const upsertContractRecord = (
    status: GeneratedContractStatus,
    extra?: Partial<GeneratedContractRecord>,
  ): GeneratedContractRecord => {
    const existing = editingRecordId
      ? (state.generatedContracts || []).find((c) => c.id === editingRecordId)
      : undefined;

    const record: GeneratedContractRecord = {
      id: existing?.id || uid(),
      numero: extra?.numero || existing?.numero || nextNumberPreview,
      template: formData.template,
      titulo: builtDoc.legalTitle,
      clientId: formData.clientId,
      clientName: formData.razaoSocial.trim() || selectedClient?.nome || 'Empresa sem nome',
      accountantId: resolvedAccountant.id,
      accountantName: resolvedAccountant.nome,
      accountantCrc: resolvedAccountant.crc,
      accountantCpf: resolvedAccountant.cpf,
      status,
      createdAt: existing?.createdAt || today,
      assinadoPorClienteEm: extra?.assinadoPorClienteEm ?? existing?.assinadoPorClienteEm,
      assinadoPorContadorEm: extra?.assinadoPorContadorEm ?? existing?.assinadoPorContadorEm,
      assinanteCliente: extra?.assinanteCliente ?? existing?.assinanteCliente,
      docId: extra?.docId ?? existing?.docId,
      renderedText: builtDoc.fullText,
      formData: { ...formData, socios: formData.socios.map((s) => ({ ...s })) },
    };

    onUpdateState(
      (prev) => {
        const list = prev.generatedContracts || [];
        const exists = list.some((item) => item.id === record.id);
        return {
          ...prev,
          generatedContracts: exists
            ? list.map((item) => (item.id === record.id ? record : item))
            : [record, ...list],
        };
      },
      `${existing ? 'Atualizou' : 'Gerou'} contrato "${builtDoc.meta.shortLabel}" (${record.numero}) para ${record.clientName}`,
    );

    setEditingRecordId(record.id);
    setCustomContractNum(record.numero);
    return record;
  };

  const handleSaveForSignature = () => {
    if (!formData.razaoSocial.trim()) {
      onNotify('Informe a Razão Social da empresa antes de salvar o contrato.');
      return;
    }
    const saved = upsertContractRecord('aguardando_assinatura');
    onNotify(`Contrato ${saved.numero} salvo e pronto para assinatura.`, true);
  };

  const handleQuickSaveManualSignature = (imageUrl: string) => {
    if (selectedClient) {
      onUpdateState(
        (prev) => ({
          ...prev,
          c: prev.c.map((c) =>
            c.id === selectedClient.id ? { ...c, assinaturaManualUrl: imageUrl } : c,
          ),
        }),
        `Cadastrou assinatura manual para ${selectedClient.nome}`,
      );
      return;
    }
    onUpdateState(
      (prev) => ({
        ...prev,
        config: {
          ...prev.config,
          prest: { ...prev.config.prest, assinaturaManualUrl: imageUrl },
        },
      }),
      'Cadastrou assinatura manual do escritório',
    );
  };

  const applyContractFinalizationSignatures = async (
    blob: Blob,
    filename: string,
    manualPlacement?: {
      page: number;
      xPercent: number;
      yPercent: number;
      widthPercent: number;
      heightPercent: number;
    },
  ) => {
    if (!signingSelection.useManualSignature && !signingSelection.useDigitalCertificate) {
      return { blob, filename, summary: [] as string[] };
    }
    const resolvedManual = resolveDocumentManualSignature({
      currentUser: signingUser,
      company: selectedClient,
      provider: state.config.prest,
      isInternalOfficeUser,
      preferredScope: signingSelection.manualSignatureScope,
    }).active;
    const selectedCert =
      hostedCerts.find((c) => c.id === signingSelection.certificateId) || hostedCerts[0] || null;
    const signed = await applyDocumentFinalizationSignatures({
      pdfBlob: blob,
      filename,
      useManualSignature: signingSelection.useManualSignature,
      manualSignature: resolvedManual,
      manualPlacement,
      useDigitalCertificate: signingSelection.useDigitalCertificate,
      certificateId: signingSelection.certificateId || selectedCert?.id,
      selectedCertificate: selectedCert,
      signerName:
        resolvedManual?.signerName ||
        selectedClient?.assinaturaManualNome ||
        selectedClient?.nome ||
        resolvedAccountant?.nome ||
        state.config.prest.contador ||
        state.config.prest.nome,
      signerDoc: resolvedManual?.signerDoc || selectedClient?.doc || state.config.prest.cpf,
      location: state.config.prest.cidade || 'Brasil',
    });
    const summary: string[] = [];
    if (signed.signedManually && resolvedManual) {
      summary.push(
        resolvedManual.source === 'user'
          ? `assinatura manual individual (${resolvedManual.signerName})`
          : 'assinatura manual',
      );
      onRecordDocumentSigningAudit?.({
        documentLabel: `Contrato "${builtDoc.legalTitle}"`,
        signatureSource: resolvedManual.source,
        signerName: resolvedManual.signerName,
        companyId: selectedClient?.id,
        companyName: selectedClient?.nome || formData.razaoSocial || state.config.prest.nome,
      });
    }
    if (signed.signedDigitally) summary.push('certificado digital');
    if (signed.digitalWarning) {
      onNotify(signed.digitalWarning, true);
    }
    return { blob: signed.blob, filename: signed.filename, summary };
  };

  const handleDownloadPdf = async (preview = false) => {
    if (!formData.razaoSocial.trim()) {
      onNotify('Informe a Razão Social da empresa antes de gerar o PDF.');
      return;
    }
    setBusyAction('pdf');
    try {
      const existing = editingRecordId
        ? (state.generatedContracts || []).find((c) => c.id === editingRecordId)
        : undefined;
      const generated = await generateContractPdf(
        builtDoc,
        resolvedAccountant,
        state.config.prest,
        existing?.status === 'assinado'
          ? {
              signedBy: existing.assinanteCliente,
              signedAt: existing.assinadoPorClienteEm || existing.assinadoPorContadorEm,
            }
          : undefined,
      );
      const { blob, filename, summary } = await applyContractFinalizationSignatures(
        generated.blob,
        generated.filename,
        generated.manualSignaturePlacement,
      );
      if (preview && onPreviewFile) {
        onPreviewFile(buildPdfPreviewTarget({ name: filename, blob }));
        onNotify(`Visualização PDF do contrato aberta (${filename}).`, true);
      } else {
        await triggerDownload(filename, blob);
        onNotify(
          summary.length
            ? `Contrato finalizado em PDF com ${summary.join(' + ')} (${filename}).`
            : `Contrato gerado em PDF (${filename}).`,
          true,
        );
      }
    } catch {
      onNotify('Não foi possível gerar o PDF do contrato.');
    } finally {
      setBusyAction(null);
    }
  };

  const handlePreviewSavedRecordPdf = async (rec: GeneratedContractRecord) => {
    if (!onPreviewFile) return;
    if (rec.docId) {
      const linkedDoc = (state.d || []).find((d) => d.id === rec.docId);
      if (linkedDoc && (linkedDoc.aid || linkedDoc.url || linkedDoc.driveWebViewLink)) {
        onPreviewFile({
          mode: 'preview',
          name: linkedDoc.nome,
          url: linkedDoc.url || '',
          aid: linkedDoc.aid,
          docId: linkedDoc.id,
          driveWebViewLink: linkedDoc.driveWebViewLink,
        });
        return;
      }
    }
    try {
      const acc = resolveDocumentAccountant(state, rec.accountantId);
      const recDoc = buildContractDocument(rec.formData, acc, state.config.prest, rec.numero);
      const generated = await generateContractPdf(
        recDoc,
        acc,
        state.config.prest,
        rec.status === 'assinado'
          ? {
              signedBy: rec.assinanteCliente,
              signedAt: rec.assinadoPorClienteEm || rec.assinadoPorContadorEm,
            }
          : undefined,
      );
      onPreviewFile(buildPdfPreviewTarget({ name: generated.filename, blob: generated.blob }));
    } catch {
      onNotify('Não foi possível abrir a prévia PDF deste contrato.');
    }
  };

  const handleDownloadDoc = async () => {
    if (!formData.razaoSocial.trim()) {
      onNotify('Informe a Razão Social da empresa antes de baixar.');
      return;
    }
    setBusyAction('doc');
    try {
      const { blob, filename } = generateContractDocBlob(
        builtDoc,
        resolvedAccountant,
        state.config.prest,
      );
      await triggerDownload(filename, blob);
      onNotify(`Contrato editável baixado (${filename}).`, true);
    } catch {
      onNotify('Não foi possível exportar o arquivo .doc.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleSendToClientArea = async () => {
    if (!formData.clientId || !selectedClient) {
      onNotify('Selecione um cliente cadastrado para enviar o contrato à Área do Cliente.');
      return;
    }
    setBusyAction('send');
    try {
      const existing = editingRecordId
        ? (state.generatedContracts || []).find((c) => c.id === editingRecordId)
        : undefined;
      const generated = await generateContractPdf(
        builtDoc,
        resolvedAccountant,
        state.config.prest,
        existing?.status === 'assinado'
          ? {
              signedBy: existing.assinanteCliente,
              signedAt: existing.assinadoPorClienteEm || existing.assinadoPorContadorEm,
              signedTimestampIso: existing.assinaturaDigital?.assinadoEmIso,
              signerIp: existing.assinaturaDigital?.signatarioIp,
              protocolo: existing.assinaturaDigital?.protocolo,
              hashSha256: existing.assinaturaDigital?.hashSha256,
            }
          : undefined,
      );
      const { blob, filename } = await applyContractFinalizationSignatures(
        generated.blob,
        generated.filename,
      );
      const aid = `cnt-${uid()}`;
      const stored = await storeUploadedBlob(aid, blob);
      const docId = uid();
      const targetDocType = formData.template === 'constituicao' ? 'constituicao' : 'altcontratual';
      const hasDocType = (state.tp || []).some((t) => t.id === targetDocType);

      const saved = upsertContractRecord(existing?.status || 'aguardando_assinatura', { docId });

      onUpdateState(
        (prev) => ({
          ...prev,
          d: [
            ...prev.d,
            {
              id: docId,
              cli: selectedClient.id,
              nome: filename,
              aid: stored.aid,
              url: stored.url,
              tam: stored.sizeBytes,
              cat: 'doc',
              tp: hasDocType ? targetDocType : 'outros',
              dir: 'e',
              desc: `${builtDoc.meta.label} (${saved.numero})`,
              data: today,
              vis: true,
            },
          ],
        }),
        `Enviou contrato ${saved.numero} para a Área do Cliente de ${selectedClient.nome}`,
      );
      onNotify(`Contrato ${saved.numero} enviado para a Área do Cliente (${selectedClient.nome}).`, true);

      if (onSyncFileToClientDrive) {
        void onSyncFileToClientDrive({
          clientId: selectedClient.id,
          filename,
          blob,
          description: `${builtDoc.meta.label} (${saved.numero})`,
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
    } catch {
      onNotify('Não foi possível enviar o contrato para a Área do Cliente.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleLoadRecord = (rec: GeneratedContractRecord) => {
    setEditingRecordId(rec.id);
    setCustomContractNum(rec.numero);
    const client = state.c.find((c) => c.id === rec.formData?.clientId);
    const acc = resolveDocumentAccountant(state, rec.formData?.accountantId || rec.accountantId);
    const base = createDefaultContractFormData(rec.template, client, acc, state.config.prest);
    const merged: ContractGeneratorFormData = {
      ...base,
      ...rec.formData,
      socios: (rec.formData?.socios || base.socios).map((s) => ({ ...s })),
    };
    merged.alteracoesSelecionadas = resolveSelectedAlterations(merged);
    setFormData(merged);
    setAtualAddr(resolveAddressForEdit(client?.enderecoDetalhado, merged.enderecoAtual));
    setNovoAddr(resolveAddressForEdit(undefined, merged.novoEndereco));
    setFilialAddr(resolveAddressForEdit(undefined, merged.filialEndereco));
    onNotify(`Modelo "${rec.numero}" carregado no formulário.`, true);
  };

  const countExistingSignatureProtocols = () =>
    (state.generatedContracts || []).filter((c) => Boolean(c.assinaturaDigital?.protocolo)).length +
    (state.m || []).filter((c) => Boolean(c.assinaturaDigital?.protocolo)).length;

  const toSignatureContext = (rec: GeneratedContractRecord | null): SignatureContractContext | null => {
    if (!rec) return null;
    const cli = state.c.find((c) => c.id === rec.clientId);
    return {
      id: rec.id,
      contractRef: rec.numero,
      contractTitle: rec.titulo || getContractTemplateMeta(rec.template).label,
      clientId: rec.clientId,
      clientName: rec.clientName,
      clientDoc: cli?.doc || rec.formData?.cnpj,
      client: cli,
      existingSignature: rec.assinaturaDigital,
    };
  };

  const handleRequestDigitalSignature = (payload: {
    signerName: string;
    signerDoc: string;
    signerEmail: string;
    signerTel: string;
    message: string;
  }) => {
    if (!requestSigTarget) return;
    try {
      const requested = createDigitalSignatureRequest({
        existingProtocolCount: countExistingSignatureProtocols(),
        requestedBy: state.config.prest.contador || 'Administrador',
        signerName: payload.signerName,
        signerDoc: payload.signerDoc,
        signerEmail: payload.signerEmail,
        signerTel: payload.signerTel,
        message: payload.message,
        protocolOverride: requestSigTarget.assinaturaDigital?.protocolo,
        tokenOverride: requestSigTarget.assinaturaDigital?.token,
      });

      onUpdateState(
        (prev) => ({
          ...prev,
          generatedContracts: (prev.generatedContracts || []).map((c) =>
            c.id === requestSigTarget.id
              ? {
                  ...c,
                  status: 'aguardando_assinatura',
                  assinaturaDigital: requested,
                }
              : c,
          ),
        }),
        `Solicitou assinatura digital do contrato ${requestSigTarget.numero} para ${requested.signatarioNome} (Protocolo ${requested.protocolo})`,
      );
      setRequestSigTarget(null);
      onNotify(
        `Solicitação de assinatura digital (${requested.protocolo}) registrada para ${requested.signatarioNome}.`,
        true,
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Não foi possível solicitar a assinatura digital.');
    }
  };

  const handleConfirmDigitalSignature = async (payload: {
    signerName: string;
    signerDoc: string;
    signerEmail: string;
    signerIp: string;
    signedAtIso: string;
    userAgent: string;
    consentAccepted: boolean;
  }) => {
    if (!signModalTarget) return;
    setSigBusy(true);
    try {
      const client = state.c.find((c) => c.id === signModalTarget.clientId);
      const docId = uid();
      const provisionalProtocol =
        signModalTarget.assinaturaDigital?.protocolo ||
        `ASS-${payload.signedAtIso.slice(0, 4)}-${String(countExistingSignatureProtocols() + 1).padStart(4, '0')}`;
      const provisionalFileName = `Auditoria-Assinatura-${provisionalProtocol}.pdf`;

      const completed = await completeDigitalSignatureRecord(signModalTarget.assinaturaDigital, {
        contractRef: signModalTarget.numero,
        contractTitle: signModalTarget.titulo || getContractTemplateMeta(signModalTarget.template).label,
        clientId: signModalTarget.clientId,
        clientName: signModalTarget.clientName,
        signerName: payload.signerName,
        signerDoc: payload.signerDoc,
        signerEmail: payload.signerEmail,
        signerIp: payload.signerIp,
        signedAtIso: payload.signedAtIso,
        userAgent: payload.userAgent,
        consentAccepted: payload.consentAccepted,
        requestedByFallback: state.config.prest.contador || 'Administrador',
        existingProtocolCount: countExistingSignatureProtocols(),
        auditDocId: docId,
        auditDocName: provisionalFileName,
      });

      const { blob, filename } = await generateDigitalSignatureAuditPdf({
        provider: state.config.prest,
        contractRef: signModalTarget.numero,
        contractTitle: signModalTarget.titulo || getContractTemplateMeta(signModalTarget.template).label,
        clientName: signModalTarget.clientName,
        clientDoc: client?.doc || signModalTarget.formData?.cnpj,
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
        clientId: signModalTarget.clientId,
        contractRef: signModalTarget.numero,
        contractTitle: signModalTarget.titulo || getContractTemplateMeta(signModalTarget.template).label,
        record: finalRecord,
        aid: stored.aid,
        url: stored.url,
        sizeBytes: stored.sizeBytes,
        preferredDocTypeId: preferredDocType,
      });

      const signedDateOnly = payload.signedAtIso.slice(0, 10);
      const targetId = signModalTarget.id;
      const targetNumero = signModalTarget.numero;
      const targetClientId = signModalTarget.clientId;

      onUpdateState(
        (prev) => ({
          ...prev,
          generatedContracts: (prev.generatedContracts || []).map((c) =>
            c.id === targetId
              ? {
                  ...c,
                  status: 'assinado',
                  assinanteCliente: finalRecord.signatarioNome,
                  assinadoPorClienteEm: signedDateOnly,
                  assinadoPorContadorEm: signedDateOnly,
                  assinaturaDigital: finalRecord,
                }
              : c,
          ),
          d: [...prev.d, auditDocItem],
        }),
        `Registrou assinatura digital do contrato ${targetNumero} por ${finalRecord.signatarioNome} (IP ${finalRecord.signatarioIp} · Protocolo ${finalRecord.protocolo}) e vinculou auditoria ao cliente`,
      );

      if (onSyncFileToClientDrive && targetClientId) {
        void onSyncFileToClientDrive({
          clientId: targetClientId,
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

      setSignModalTarget(null);
      onNotify(
        `Assinatura digital concluída (${finalRecord.protocolo} · IP ${finalRecord.signatarioIp}). Certificado PDF vinculado ao cliente.`,
        true,
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Não foi possível registrar a assinatura digital.');
    } finally {
      setSigBusy(false);
    }
  };

  const handleOpenCertSignContract = (rec: GeneratedContractRecord) => {
    const cli = state.c.find((c) => c.id === rec.clientId);
    const tplLabel = rec.titulo || getContractTemplateMeta(rec.template).label;
    setCertSignModal({
      open: true,
      record: rec,
      target: {
        documentName: `${rec.numero}.pdf`,
        contractRef: rec.numero,
        contractTitle: tplLabel,
        clientId: rec.clientId,
        clientName: rec.clientName,
        client: cli,
        existingSignature: rec.assinaturaDigital,
        resolvePdfBytes: async () => {
          const acc = resolveDocumentAccountant(state, rec.accountantId);
          const docBuilt = buildContractDocument(rec.formData, acc, state.config.prest, rec.numero);
          const { blob } = await generateContractPdf(docBuilt, acc, state.config.prest);
          return blobToUint8Array(blob);
        },
      },
    });
  };

  const handleContractCertSigned = async (result: DocumentSignatureCompletionPayload) => {
    const rec = certSignModal.record;
    if (!rec) return;

    const signedAid = `sigpdf-${uid()}`;
    const storedSigned = await storeUploadedBlob(signedAid, result.signedPdfBlob);
    const signedDocId = uid();

    const auditAid = `sigaud-${uid()}`;
    const storedAudit = await storeUploadedBlob(auditAid, result.auditPdfBlob);
    const auditDocId = uid();

    const preferredType = (state.tp || []).some((t) => t.id === 'altcontratual')
      ? 'altcontratual'
      : 'outros';
    const methodLabel = result.method === 'a1' ? 'Certificado A1 (Automático)' : 'Token / Cartão A3';
    const finalRecord = {
      ...result.auditRecord,
      auditDocId,
      auditDocName: result.auditFileName,
    };

    const signedDateOnly = (result.auditRecord.assinadoEmIso || new Date().toISOString()).slice(0, 10);

    const newDocs = rec.clientId
      ? [
          {
            id: signedDocId,
            cli: rec.clientId,
            nome: result.signedFileName,
            aid: storedSigned.aid,
            url: storedSigned.url,
            tam: storedSigned.sizeBytes,
            cat: 'doc' as const,
            tp: preferredType,
            dir: 'e' as const,
            ref: rec.numero,
            desc: `Contrato ${rec.numero} assinado via ${methodLabel} · ${result.auditRecord.protocolo}`,
            data: today,
            vis: true,
            assinaturaDigital: finalRecord,
          },
          buildSignatureAuditDocumentItem({
            docId: auditDocId,
            clientId: rec.clientId,
            contractRef: rec.numero,
            contractTitle: rec.titulo || getContractTemplateMeta(rec.template).label,
            record: finalRecord,
            aid: storedAudit.aid,
            url: storedAudit.url,
            sizeBytes: storedAudit.sizeBytes,
            preferredDocTypeId: preferredType,
          }),
        ]
      : [];

    const finalLogItem = {
      ...result.logItem,
      signedDocId: rec.clientId ? signedDocId : undefined,
      signedDocAid: storedSigned.aid,
      signedDocUrl: storedSigned.url,
      auditDocId: rec.clientId ? auditDocId : undefined,
      auditDocAid: storedAudit.aid,
      auditDocUrl: storedAudit.url,
    };

    onUpdateState(
      (prev) => ({
        ...prev,
        generatedContracts: (prev.generatedContracts || []).map((c) =>
          c.id === rec.id
            ? {
                ...c,
                status: 'assinado',
                docId: rec.clientId ? signedDocId : c.docId,
                assinanteCliente: finalRecord.signatarioNome,
                assinadoPorClienteEm: signedDateOnly,
                assinadoPorContadorEm: signedDateOnly,
                assinaturaDigital: finalRecord,
              }
            : c,
        ),
        d: newDocs.length > 0 ? [...prev.d, ...newDocs] : prev.d,
        signedDocuments: [finalLogItem, ...(prev.signedDocuments || [])],
      }),
      `Assinou contrato ${rec.numero} via ${methodLabel} (${finalRecord.protocolo})`,
    );

    if (onSyncFileToClientDrive && rec.clientId) {
      void onSyncFileToClientDrive({
        clientId: rec.clientId,
        filename: result.signedFileName,
        blob: result.signedPdfBlob,
        description: `Contrato ${rec.numero} assinado via ${methodLabel}`,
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

    setCertSignModal({ open: false, record: null, target: null });
    onNotify(
      `Contrato ${rec.numero} assinado com ${methodLabel} (${finalRecord.protocolo}). PDF assinado e auditoria vinculados ao cliente.`,
      true,
    );
  };

  const handleDownloadAuditPdf = async (rec: GeneratedContractRecord) => {
    if (!rec.assinaturaDigital) return;
    const client = state.c.find((c) => c.id === rec.clientId);
    const { blob, filename } = await generateDigitalSignatureAuditPdf({
      provider: state.config.prest,
      contractRef: rec.numero,
      contractTitle: rec.titulo || getContractTemplateMeta(rec.template).label,
      clientName: rec.clientName,
      clientDoc: client?.doc || rec.formData?.cnpj,
      record: rec.assinaturaDigital,
    });
    await triggerDownload(filename, blob);
  };

  const handleCopyPortalLink = async () => {
    if (!clientPortalUrl) return;
    try {
      await navigator.clipboard.writeText(clientPortalUrl);
      onNotify('Link de acesso à Área do Cliente copiado.', true);
    } catch {
      onNotify('Não foi possível copiar automaticamente.');
    }
  };

  const savedContracts = (state.generatedContracts || []).filter((c) => {
    if (histFilterTemplate && c.template !== histFilterTemplate) return false;
    if (histSearch.trim()) {
      const q = histSearch.trim().toLowerCase();
      const hay = `${c.numero} ${c.clientName} ${c.titulo} ${c.accountantName}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  const activeTemplateMeta = getContractTemplateMeta(formData.template);
  const supportsMultiAlterations = Boolean(activeTemplateMeta.supportsMultiAlterations);
  const selectedAlterations = supportsMultiAlterations ? resolveSelectedAlterations(formData) : [];
  const hasAlteration = (opt: ContractAlterationOption) => selectedAlterations.includes(opt);

  const handleToggleAlterationOption = (opt: ContractAlterationOption) => {
    setFormData((prev) => {
      const current = new Set(resolveSelectedAlterations(prev));
      if (current.has(opt)) {
        current.delete(opt);
      } else {
        current.add(opt);
      }
      const ordered = CONTRACT_ALTERATION_OPTIONS.map((o) => o.id).filter((id) => current.has(id));
      return {
        ...prev,
        alteracoesSelecionadas: ordered,
        consolidarContrato: opt === 'consolidacao' ? ordered.includes('consolidacao') : prev.consolidarContrato,
      };
    });
  };

  const isTransformation =
    formData.template === 'transformacao_ei_ltda' || formData.template === 'transformacao_ltda_ei';
  const isServiceContract = formData.template === 'prestacao_servicos_contabeis';
  const isBilateralCommercialContract =
    formData.template === 'prestacao_servicos_geral' ||
    formData.template === 'locacao_comercial' ||
    formData.template === 'parceria_comercial' ||
    formData.template === 'confissao_divida' ||
    formData.template === 'nda_confidencialidade' ||
    formData.template === 'procuracao_empresarial';
  const showPartnersSection = !isBilateralCommercialContract && formData.template !== 'transformacao_ltda_ei';
  const visibleTemplates =
    templateGroup === 'todos'
      ? CONTRACT_TEMPLATES
      : CONTRACT_TEMPLATES.filter((t) => getTemplateGroup(t.id) === templateGroup);

  return (
    <div className="space-y-6">
      {/* 1. Template Selector Grid */}
      <section className="space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-lg font-extrabold tracking-tight text-[#0B1F40] dark:text-[#F1F3F8]">
              Gerador de Contratos ({CONTRACT_TEMPLATES.length} modelos)
            </h2>
            <p className="text-xs text-[#4B5A73] dark:text-[#B3BFD3]">
              Escolha entre modelos societários, múltiplas alterações simultâneas, serviços, locação, dívida, NDA e procuração.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <VoiceFormButton
              context={voiceContext}
              onApplyValues={handleApplyVoiceValues}
              sessionKey={editingRecordId || `contrato-${formData.template}`}
              onNotify={onNotify}
              exampleHint="Gere um contrato de prestação de serviços contábeis para a empresa cadastrada, honorários mensais de mil e duzentos reais com vencimento todo dia dez."
            />
            {editingRecordId && (
              <button
                type="button"
                onClick={() => handleSelectTemplate(formData.template)}
                className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] px-3 py-1.5 text-xs font-bold cursor-pointer whitespace-nowrap"
              >
                + Novo contrato limpo
              </button>
            )}
          </div>
        </div>

        {/* Category Filter Tabs */}
        <div className="flex flex-wrap items-center gap-1.5">
          {TEMPLATE_GROUPS.map((grp) => {
            const active = templateGroup === grp.id;
            return (
              <button
                key={grp.id}
                type="button"
                onClick={() => setTemplateGroup(grp.id)}
                className={`rounded-xl px-3 py-1.5 text-xs font-bold transition cursor-pointer whitespace-nowrap ${
                  active
                    ? 'bg-[#0B1F40] dark:bg-[#D4A437] text-white dark:text-[#1A1305]'
                    : 'border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] text-[#4B5A73] dark:text-[#B3BFD3] hover:border-[#8C6A12]'
                }`}
              >
                {grp.label}
              </button>
            );
          })}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
          {visibleTemplates.map((tpl) => {
            const active = formData.template === tpl.id;
            return (
              <button
                key={tpl.id}
                type="button"
                onClick={() => handleSelectTemplate(tpl.id)}
                className={`text-left rounded-xl border p-3 transition cursor-pointer ${
                  active
                    ? 'border-[#0B1F40] dark:border-[#D4A437] bg-[#0B1F40] text-white dark:bg-[#17263F] dark:text-[#F1F3F8] shadow-xs'
                    : 'border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] hover:border-[#8C6A12] dark:hover:border-[#D4A437]'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-extrabold">{tpl.label}</span>
                  <span
                    className={`text-[10px] font-bold uppercase tracking-wider shrink-0 ${
                      active ? 'text-[#D4A437]' : 'text-[#8C6A12] dark:text-[#D4A437]'
                    }`}
                  >
                    {tpl.shortLabel}
                  </span>
                </div>
                <p
                  className={`mt-1 text-xs leading-snug ${
                    active ? 'text-[#D6E0F0]' : 'text-[#4B5A73] dark:text-[#B3BFD3]'
                  }`}
                >
                  {tpl.summary}
                </p>
              </button>
            );
          })}
        </div>
      </section>

      {/* 2. Form + Live Document Preview */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        {/* Structured Form Column */}
        <div className="xl:col-span-7 space-y-4">
          {/* Card 1: Client, Accountant & Company Core Info */}
          <section className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] p-4 space-y-3.5">
            <h3 className="text-sm font-extrabold text-[#0B1F40] dark:text-[#F1F3F8]">
              {isServiceContract
                ? '1. Tomador dos Serviços (Contratante)'
                : isBilateralCommercialContract
                  ? '1. Empresa Principal / Cliente'
                  : '1. Empresa, Cliente e Dados Básicos'}
            </h3>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
                Cliente cadastrado
                <select
                  value={formData.clientId}
                  onChange={(e) => handleClientChange(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal text-[#0B1F40] dark:text-[#F1F3F8]"
                >
                  <option value="">Preenchimento avulso (sem vínculo)</option>
                  {state.c.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.nome}
                    </option>
                  ))}
                </select>
              </label>

              {!isServiceContract && !isBilateralCommercialContract ? (
                <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
                  Registro de referência (interno)
                  <select
                    value={resolvedAccountant.id}
                    onChange={(e) => setFormData((prev) => ({ ...prev, accountantId: e.target.value }))}
                    className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal text-[#0B1F40] dark:text-[#F1F3F8]"
                  >
                    {(state.accountants || []).filter((a) => a.ativo).length > 0 ? (
                      (state.accountants || [])
                        .filter((a) => a.ativo)
                        .map((acc) => (
                          <option key={acc.id} value={acc.id}>
                            {acc.nome} · {acc.crc}
                          </option>
                        ))
                    ) : (
                      <option value={resolvedAccountant.id}>
                        {formatAccountantCredential(resolvedAccountant)}
                      </option>
                    )}
                  </select>
                </label>
              ) : (
                <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
                  Representante legal assinante
                  <input
                    value={formData.tomadorRepresentante || ''}
                    onChange={(e) => setFormData((p) => ({ ...p, tomadorRepresentante: e.target.value }))}
                    placeholder="Nome de quem assina pela empresa"
                    className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal"
                  />
                </label>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
                {isServiceContract ? 'Razão social / Nome do tomador *' : 'Razão social *'}
                <input
                  required
                  value={formData.razaoSocial}
                  onChange={(e) => setFormData((p) => ({ ...p, razaoSocial: e.target.value }))}
                  placeholder="Ex.: Empresa Modelo Ltda"
                  className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal"
                />
              </label>
              {isServiceContract || isBilateralCommercialContract ? (
                <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
                  CPF do representante
                  <input
                    inputMode="numeric"
                    maxLength={14}
                    value={formData.tomadorRepresentanteCpf || ''}
                    onChange={(e) =>
                      setFormData((p) => ({ ...p, tomadorRepresentanteCpf: formatCpf(e.target.value) }))
                    }
                    placeholder="000.000.000-00"
                    className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal font-mono-num"
                  />
                </label>
              ) : (
                <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
                  Nome fantasia
                  <input
                    value={formData.nomeFantasia}
                    onChange={(e) => setFormData((p) => ({ ...p, nomeFantasia: e.target.value }))}
                    className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal"
                  />
                </label>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
              <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
                {isServiceContract || isBilateralCommercialContract ? 'CNPJ / CPF' : 'CNPJ'}
                <input
                  inputMode="numeric"
                  maxLength={18}
                  value={formData.cnpj}
                  onChange={(e) =>
                    setFormData((p) => ({
                      ...p,
                      cnpj:
                        isServiceContract || isBilateralCommercialContract
                          ? formatCpfOrCnpj(e.target.value)
                          : formatCnpj(e.target.value),
                    }))
                  }
                  placeholder="00.000.000/0001-00"
                  className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal font-mono-num"
                />
              </label>
              {!isServiceContract && !isBilateralCommercialContract && (
                <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
                  NIRE (Junta)
                  <input
                    value={formData.nire}
                    onChange={(e) => setFormData((p) => ({ ...p, nire: e.target.value }))}
                    placeholder="Opcional"
                    className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal font-mono-num"
                  />
                </label>
              )}
              <label className={`${isServiceContract || isBilateralCommercialContract ? 'sm:col-span-2' : ''} block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]`}>
                Cidade / Foro *
                <input
                  value={formData.cidadeForo}
                  onChange={(e) => setFormData((p) => ({ ...p, cidadeForo: e.target.value }))}
                  className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal"
                />
              </label>
              <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
                Data do documento
                <input
                  type="date"
                  value={formData.dataDocumento}
                  onChange={(e) => setFormData((p) => ({ ...p, dataDocumento: e.target.value }))}
                  className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal font-mono-num"
                />
              </label>
            </div>

            <AddressFields
              value={atualAddr}
              onChange={handleAtualAddrChange}
              compact
              showSummaryPreview
              title={isServiceContract ? 'Endereço do tomador dos serviços' : 'Endereço da sede atual'}
            />

            {(!isServiceContract &&
              (!supportsMultiAlterations || hasAlteration('objeto_cnae') || hasAlteration('consolidacao'))) && (
              <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
                Objeto social e atividades (CNAEs)
                <textarea
                  rows={2}
                  value={formData.objetoSocial}
                  onChange={(e) => setFormData((p) => ({ ...p, objetoSocial: e.target.value }))}
                  className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal"
                />
              </label>
            )}
          </section>

          {/* Card 2: Template-specific & Multi-alteration Form Fields */}
          <section className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] p-4 space-y-3.5">
            <h3 className="text-sm font-extrabold text-[#0B1F40] dark:text-[#F1F3F8]">
              2. Dados variáveis — {builtDoc.meta.label}
            </h3>

            {/* Multi-Alteration Checklist */}
            {supportsMultiAlterations && (
              <div className="rounded-xl border border-[#C9A23A]/40 bg-[#FDF8EC]/70 dark:bg-[#17263F] p-3.5 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-xs font-extrabold text-[#0B1F40] dark:text-[#F1F3F8]">
                      Escolha quantas alterações desejar incluir neste contrato ({selectedAlterations.length} selecionada(s))
                    </div>
                    <div className="text-[11px] text-[#4B5A73] dark:text-[#B3BFD3]">
                      Marque livremente uma ou várias alterações simultâneas; todas as cláusulas serão numeradas automaticamente.
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        setFormData((p) => ({
                          ...p,
                          alteracoesSelecionadas: CONTRACT_ALTERATION_OPTIONS.map((o) => o.id),
                          consolidarContrato: true,
                        }))
                      }
                      className="rounded-lg border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] px-2.5 py-1 text-[11px] font-bold cursor-pointer"
                    >
                      Marcar todas
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setFormData((p) => ({
                          ...p,
                          alteracoesSelecionadas: getDefaultAlterationsForTemplate(p.template),
                          consolidarContrato: getDefaultAlterationsForTemplate(p.template).includes('consolidacao'),
                        }))
                      }
                      className="rounded-lg border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] px-2.5 py-1 text-[11px] font-bold cursor-pointer"
                    >
                      Padrão
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {CONTRACT_ALTERATION_OPTIONS.map((opt) => {
                    const checked = hasAlteration(opt.id);
                    return (
                      <label
                        key={opt.id}
                        className={`flex items-start gap-2 rounded-lg border p-2 text-xs cursor-pointer transition ${
                          checked
                            ? 'border-[#0B1F40] dark:border-[#D4A437] bg-white dark:bg-[#111F36]'
                            : 'border-[#E0E4EC] dark:border-[#22314D] bg-white/60 dark:bg-[#0D192D]/60 opacity-85'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => handleToggleAlterationOption(opt.id)}
                          className="mt-0.5 h-3.5 w-3.5 accent-[#0B1F40] shrink-0"
                        />
                        <div className="min-w-0">
                          <div className="font-bold text-[#0B1F40] dark:text-[#F1F3F8]">{opt.label}</div>
                          <div className="text-[11px] text-[#4B5A73] dark:text-[#B3BFD3] leading-snug">
                            {opt.description}
                          </div>
                        </div>
                      </label>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Alteration Subforms triggered dynamically by checked alterations */}
            {supportsMultiAlterations && hasAlteration('razao_social') && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 rounded-xl border border-[#E0E4EC] dark:border-[#22314D] p-3">
                <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
                  Nova razão social *
                  <input
                    value={formData.novaRazaoSocial}
                    onChange={(e) => setFormData((p) => ({ ...p, novaRazaoSocial: e.target.value }))}
                    placeholder="Ex.: Nova Denominação Empresarial LTDA"
                    className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal"
                  />
                </label>
                <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
                  Novo nome fantasia
                  <input
                    value={formData.novoNomeFantasia || ''}
                    onChange={(e) => setFormData((p) => ({ ...p, novoNomeFantasia: e.target.value }))}
                    placeholder="Opcional"
                    className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal"
                  />
                </label>
              </div>
            )}

            {supportsMultiAlterations && hasAlteration('endereco') && (
              <div className="space-y-3 rounded-xl border border-[#E0E4EC] dark:border-[#22314D] p-3">
                <AddressFields
                  value={anteriorAddr}
                  onChange={handleAnteriorAddrChange}
                  compact
                  showSummaryPreview
                  title="Endereço anterior da sede"
                />
                <AddressFields
                  value={novoAddr}
                  onChange={handleNovoAddrChange}
                  compact
                  showSummaryPreview
                  title="Novo endereço da sede"
                />
              </div>
            )}

            {supportsMultiAlterations && hasAlteration('socios') && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 rounded-xl border border-[#E0E4EC] dark:border-[#22314D] p-3">
                <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
                  Tipo de alteração societária
                  <select
                    value={formData.sociosMovimentacao}
                    onChange={(e) =>
                      setFormData((p) => ({
                        ...p,
                        sociosMovimentacao: e.target.value as ContractGeneratorFormData['sociosMovimentacao'],
                      }))
                    }
                    className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal"
                  >
                    <option value="admissao">Admissão de novo(s) sócio(s)</option>
                    <option value="retirada">Retirada de sócio(s)</option>
                    <option value="cessao">Cessão e transferência de quotas</option>
                    <option value="composicao">Reestruturação geral do quadro societário</option>
                  </select>
                </label>
                <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
                  Capital social vigente (R$)
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={formData.capitalAtual}
                    onChange={(e) => setFormData((p) => ({ ...p, capitalAtual: Number(e.target.value) }))}
                    className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal font-mono-num"
                  />
                </label>
              </div>
            )}

            {supportsMultiAlterations && hasAlteration('capital_social') && (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 rounded-xl border border-[#E0E4EC] dark:border-[#22314D] p-3">
                <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
                  Capital anterior (R$)
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={formData.capitalAtual}
                    onChange={(e) => setFormData((p) => ({ ...p, capitalAtual: Number(e.target.value) }))}
                    className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal font-mono-num"
                  />
                </label>
                <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
                  Novo capital social (R$)
                  <input
                    type="number"
                    min="0.01"
                    step="0.01"
                    value={formData.capitalNovo}
                    onChange={(e) => setFormData((p) => ({ ...p, capitalNovo: Number(e.target.value) }))}
                    className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal font-mono-num"
                  />
                </label>
                <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
                  Forma de integralização
                  <input
                    value={formData.formaIntegralizacao}
                    onChange={(e) => setFormData((p) => ({ ...p, formaIntegralizacao: e.target.value }))}
                    className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal"
                  />
                </label>
              </div>
            )}

            {supportsMultiAlterations && hasAlteration('pro_labore') && (
              <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
                Regra de pró-labore e lucros
                <input
                  value={formData.proLaboreValor || ''}
                  onChange={(e) => setFormData((p) => ({ ...p, proLaboreValor: e.target.value }))}
                  placeholder="Ex.: 1 salário mínimo vigente ou valor deliberado mensalmente"
                  className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal"
                />
              </label>
            )}

            {((supportsMultiAlterations && hasAlteration('filial')) || formData.template === 'abertura_filial') && (
              <div className="space-y-3 rounded-xl border border-[#E0E4EC] dark:border-[#22314D] p-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
                    Operação na filial
                    <select
                      value={formData.filialTipoOperacao || 'abertura'}
                      onChange={(e) =>
                        setFormData((p) => ({
                          ...p,
                          filialTipoOperacao: e.target.value as ContractGeneratorFormData['filialTipoOperacao'],
                        }))
                      }
                      className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal"
                    >
                      <option value="abertura">Abertura de filial</option>
                      <option value="alteracao">Alteração cadastral da filial</option>
                      <option value="encerramento">Encerramento / baixa de filial</option>
                    </select>
                  </label>
                  <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
                    CNPJ da filial (se houver)
                    <input
                      value={formData.filialCnpj || ''}
                      onChange={(e) => setFormData((p) => ({ ...p, filialCnpj: e.target.value }))}
                      placeholder="00.000.000/0002-00"
                      className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal font-mono-num"
                    />
                  </label>
                </div>
                <AddressFields
                  value={filialAddr}
                  onChange={handleFilialAddrChange}
                  compact
                  showSummaryPreview
                  title="Endereço da filial"
                />
                <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
                  Atividades da filial
                  <input
                    value={formData.filialObjeto || ''}
                    onChange={(e) => setFormData((p) => ({ ...p, filialObjeto: e.target.value }))}
                    className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal"
                  />
                </label>
              </div>
            )}

            {supportsMultiAlterations && hasAlteration('prazo_exercicio') && (
              <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
                Prazo de duração e exercício social
                <input
                  value={formData.prazoDuracaoNovo || ''}
                  onChange={(e) => setFormData((p) => ({ ...p, prazoDuracaoNovo: e.target.value }))}
                  className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal"
                />
              </label>
            )}

            {isTransformation && (
              <div className="space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
                    {formData.template === 'transformacao_ei_ltda'
                      ? 'Nova razão social (LTDA) *'
                      : 'Nova firma empresarial (EI) *'}
                    <input
                      required
                      value={formData.novaRazaoSocial}
                      onChange={(e) => setFormData((p) => ({ ...p, novaRazaoSocial: e.target.value }))}
                      placeholder={
                        formData.template === 'transformacao_ei_ltda'
                          ? 'Ex.: Comercio Modelo LTDA'
                          : 'Ex.: Maria Silva - EI'
                      }
                      className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal"
                    />
                  </label>
                  <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
                    {formData.template === 'transformacao_ei_ltda'
                      ? 'Nome do Empresário Individual originário *'
                      : 'Nome do Titular Individual remanescente *'}
                    <input
                      value={formData.titularNome}
                      onChange={(e) => setFormData((p) => ({ ...p, titularNome: e.target.value }))}
                      placeholder="Nome completo do titular"
                      className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal"
                    />
                  </label>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
                    CPF do titular
                    <input
                      inputMode="numeric"
                      maxLength={14}
                      value={formData.titularCpf}
                      onChange={(e) => setFormData((p) => ({ ...p, titularCpf: formatCpf(e.target.value) }))}
                      placeholder="000.000.000-00"
                      className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal font-mono-num"
                    />
                  </label>
                  <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
                    RG do titular
                    <input
                      value={formData.titularRg}
                      onChange={(e) => setFormData((p) => ({ ...p, titularRg: e.target.value }))}
                      className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal font-mono-num"
                    />
                  </label>
                  <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
                    Capital social (R$)
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      value={formData.template === 'transformacao_ei_ltda' ? formData.capitalNovo : formData.capitalAtual}
                      onChange={(e) => {
                        const val = Number(e.target.value);
                        setFormData((p) => ({
                          ...p,
                          capitalAtual: val,
                          capitalNovo: val,
                        }));
                      }}
                      className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal font-mono-num"
                    />
                  </label>
                </div>

                <AddressFields
                  value={titularAddr}
                  onChange={handleTitularAddrChange}
                  compact
                  showSummaryPreview
                  title="Endereço residencial do titular"
                />
              </div>
            )}

            {formData.template === 'constituicao' && (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
                  Capital social inicial (R$)
                  <input
                    type="number"
                    min="0.01"
                    step="0.01"
                    value={formData.capitalAtual}
                    onChange={(e) => setFormData((p) => ({ ...p, capitalAtual: Number(e.target.value) }))}
                    className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal font-mono-num"
                  />
                </label>
                <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
                  Valor nominal da quota (R$)
                  <input
                    type="number"
                    min="0.01"
                    step="0.01"
                    value={formData.valorQuota}
                    onChange={(e) => setFormData((p) => ({ ...p, valorQuota: Number(e.target.value) || 1 }))}
                    className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal font-mono-num"
                  />
                </label>
                <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
                  Forma de integralização
                  <input
                    value={formData.formaIntegralizacao}
                    onChange={(e) => setFormData((p) => ({ ...p, formaIntegralizacao: e.target.value }))}
                    className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal"
                  />
                </label>
              </div>
            )}

            {formData.template === 'distrato_social' && (
              <div className="space-y-3">
                <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
                  Motivo do distrato / encerramento
                  <textarea
                    rows={2}
                    value={formData.motivoDistrato || ''}
                    onChange={(e) => setFormData((p) => ({ ...p, motivoDistrato: e.target.value }))}
                    className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal"
                  />
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
                    Responsável pelo passivo e guarda dos livros
                    <input
                      value={formData.responsavelPassivoNome || ''}
                      onChange={(e) => setFormData((p) => ({ ...p, responsavelPassivoNome: e.target.value }))}
                      placeholder="Nome do sócio responsável"
                      className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal"
                    />
                  </label>
                  <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
                    CPF do responsável
                    <input
                      inputMode="numeric"
                      maxLength={14}
                      value={formData.responsavelPassivoDoc || ''}
                      onChange={(e) =>
                        setFormData((p) => ({ ...p, responsavelPassivoDoc: formatCpf(e.target.value) }))
                      }
                      placeholder="000.000.000-00"
                      className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal font-mono-num"
                    />
                  </label>
                </div>
                <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
                  Local de guarda dos livros contábeis
                  <input
                    value={formData.guardaLivrosLocal || ''}
                    onChange={(e) => setFormData((p) => ({ ...p, guardaLivrosLocal: e.target.value }))}
                    className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal"
                  />
                </label>
              </div>
            )}

            {(formData.template === 'cessao_quotas' || formData.template === 'acordo_socios') && (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
                  {formData.template === 'cessao_quotas' ? 'Preço global da cessão (R$)' : 'Alçada mínima aprovação (R$)'}
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={formData.valorTotalOuMensal ?? 50000}
                    onChange={(e) => setFormData((p) => ({ ...p, valorTotalOuMensal: Number(e.target.value) }))}
                    className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal font-mono-num"
                  />
                </label>
                <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
                  Capital social (R$)
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={formData.capitalAtual}
                    onChange={(e) => setFormData((p) => ({ ...p, capitalAtual: Number(e.target.value) }))}
                    className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal font-mono-num"
                  />
                </label>
                <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
                  {formData.template === 'cessao_quotas' ? 'Forma de pagamento' : 'Pró-labore pactuado'}
                  <input
                    value={
                      formData.template === 'cessao_quotas'
                        ? formData.formaPagamentoGeral || ''
                        : formData.proLaboreValor || ''
                    }
                    onChange={(e) =>
                      setFormData((p) =>
                        formData.template === 'cessao_quotas'
                          ? { ...p, formaPagamentoGeral: e.target.value }
                          : { ...p, proLaboreValor: e.target.value },
                      )
                    }
                    className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal"
                  />
                </label>
              </div>
            )}

            {isServiceContract && (
              <div className="space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
                    Escritório contratado (Prestadora) *
                    <input
                      value={formData.prestadoraNome || ''}
                      onChange={(e) => setFormData((p) => ({ ...p, prestadoraNome: e.target.value }))}
                      placeholder="Ex.: Escritório Contábil Silva Ltda"
                      className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal"
                    />
                  </label>
                  <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
                    CNPJ / CPF do escritório contratado
                    <input
                      inputMode="numeric"
                      maxLength={18}
                      value={formData.prestadoraDoc || ''}
                      onChange={(e) =>
                        setFormData((p) => ({ ...p, prestadoraDoc: formatCpfOrCnpj(e.target.value) }))
                      }
                      placeholder="00.000.000/0001-00"
                      className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal font-mono-num"
                    />
                  </label>
                </div>

                <AddressFields
                  value={prestadoraAddr}
                  onChange={handlePrestadoraAddrChange}
                  compact
                  showSummaryPreview
                  title="Endereço do escritório contratado"
                />

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
                    Honorários mensais (R$)
                    <input
                      type="number"
                      min="0.01"
                      step="0.01"
                      value={formData.honorariosMensais ?? 650}
                      onChange={(e) => setFormData((p) => ({ ...p, honorariosMensais: Number(e.target.value) }))}
                      className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal font-mono-num"
                    />
                  </label>
                  <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
                    Dia do vencimento
                    <input
                      type="number"
                      min="1"
                      max="28"
                      value={formData.diaVencimentoHonorarios ?? 10}
                      onChange={(e) =>
                        setFormData((p) => ({ ...p, diaVencimentoHonorarios: Number(e.target.value) }))
                      }
                      className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal font-mono-num"
                    />
                  </label>
                  <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
                    Índice de reajuste
                    <input
                      value={formData.indiceReajuste || ''}
                      onChange={(e) => setFormData((p) => ({ ...p, indiceReajuste: e.target.value }))}
                      className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal"
                    />
                  </label>
                </div>

                <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
                  Vigência e renovação
                  <input
                    value={formData.vigenciaContrato || ''}
                    onChange={(e) => setFormData((p) => ({ ...p, vigenciaContrato: e.target.value }))}
                    className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal"
                  />
                </label>

                <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
                  Escopo dos serviços contábeis contratados
                  <textarea
                    rows={3}
                    value={formData.escopoServicosContabeis || ''}
                    onChange={(e) =>
                      setFormData((p) => ({ ...p, escopoServicosContabeis: e.target.value }))
                    }
                    className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal"
                  />
                </label>
              </div>
            )}

            {isBilateralCommercialContract && (
              <div className="space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
                    {formData.template === 'locacao_comercial'
                      ? 'Nome / Razão social do Locador(a) *'
                      : formData.template === 'confissao_divida'
                        ? 'Nome / Razão social do Credor(a) *'
                        : formData.template === 'procuracao_empresarial'
                          ? 'Nome completo do Procurador Outorgado *'
                          : 'Nome / Razão social da outra parte *'}
                    <input
                      value={formData.contraparteNome || ''}
                      onChange={(e) => setFormData((p) => ({ ...p, contraparteNome: e.target.value }))}
                      placeholder="Nome ou razão social"
                      className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal"
                    />
                  </label>
                  <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
                    CPF / CNPJ da outra parte
                    <input
                      inputMode="numeric"
                      maxLength={18}
                      value={formData.contraparteDoc || ''}
                      onChange={(e) =>
                        setFormData((p) => ({ ...p, contraparteDoc: formatCpfOrCnpj(e.target.value) }))
                      }
                      placeholder="00.000.000/0001-00"
                      className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal font-mono-num"
                    />
                  </label>
                </div>

                <AddressFields
                  value={contraparteAddr}
                  onChange={handleContraparteAddrChange}
                  compact
                  showSummaryPreview
                  title="Endereço da outra parte"
                />

                {formData.template === 'locacao_comercial' && (
                  <div className="space-y-3">
                    <AddressFields
                      value={imovelAddr}
                      onChange={handleImovelAddrChange}
                      compact
                      showSummaryPreview
                      title="Endereço do imóvel locado"
                      subtitle="Deixe em branco para usar o endereço da sede"
                    />
                    <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
                      Matrícula / Registro
                      <input
                        value={formData.imovelMatricula || ''}
                        onChange={(e) => setFormData((p) => ({ ...p, imovelMatricula: e.target.value }))}
                        className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal"
                      />
                    </label>
                  </div>
                )}

                {(formData.template === 'prestacao_servicos_geral' ||
                  formData.template === 'locacao_comercial' ||
                  formData.template === 'parceria_comercial' ||
                  formData.template === 'confissao_divida') && (
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
                      {formData.template === 'locacao_comercial'
                        ? 'Aluguel mensal (R$)'
                        : formData.template === 'confissao_divida'
                          ? 'Valor total da dívida (R$)'
                          : 'Valor / Repasse (R$)'}
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        value={formData.valorTotalOuMensal ?? 2500}
                        onChange={(e) =>
                          setFormData((p) => ({ ...p, valorTotalOuMensal: Number(e.target.value) }))
                        }
                        className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal font-mono-num"
                      />
                    </label>
                    {formData.template === 'confissao_divida' ? (
                      <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
                        Nº de parcelas
                        <input
                          type="number"
                          min="1"
                          max="120"
                          value={formData.quantidadeParcelas ?? 6}
                          onChange={(e) =>
                            setFormData((p) => ({ ...p, quantidadeParcelas: Number(e.target.value) }))
                          }
                          className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal font-mono-num"
                        />
                      </label>
                    ) : (
                      <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
                        Vigência / Prazo
                        <input
                          value={formData.vigenciaContrato || ''}
                          onChange={(e) => setFormData((p) => ({ ...p, vigenciaContrato: e.target.value }))}
                          className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal"
                        />
                      </label>
                    )}
                    <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
                      Multa contratual (%)
                      <input
                        type="number"
                        min="0"
                        max="100"
                        value={formData.multaContratualPercent ?? 10}
                        onChange={(e) =>
                          setFormData((p) => ({ ...p, multaContratualPercent: Number(e.target.value) }))
                        }
                        className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal font-mono-num"
                      />
                    </label>
                  </div>
                )}

                {formData.template === 'nda_confidencialidade' && (
                  <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
                    Prazo de sigilo após encerramento (anos)
                    <input
                      type="number"
                      min="1"
                      max="50"
                      value={formData.prazoSigiloAnos ?? 5}
                      onChange={(e) => setFormData((p) => ({ ...p, prazoSigiloAnos: Number(e.target.value) }))}
                      className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal font-mono-num"
                    />
                  </label>
                )}

                {formData.template === 'procuracao_empresarial' ? (
                  <>
                    <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
                      Poderes específicos outorgados
                      <textarea
                        rows={3}
                        value={formData.poderesProcuracao || ''}
                        onChange={(e) => setFormData((p) => ({ ...p, poderesProcuracao: e.target.value }))}
                        className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal"
                      />
                    </label>
                    <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
                      Validade da procuração
                      <input
                        value={formData.validadeProcuracao || ''}
                        onChange={(e) => setFormData((p) => ({ ...p, validadeProcuracao: e.target.value }))}
                        className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal"
                      />
                    </label>
                  </>
                ) : (
                  <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
                    Descrição do escopo / origem do acordo
                    <textarea
                      rows={2}
                      value={formData.escopoServicosContabeis || ''}
                      onChange={(e) =>
                        setFormData((p) => ({ ...p, escopoServicosContabeis: e.target.value }))
                      }
                      className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal"
                    />
                  </label>
                )}
              </div>
            )}

            {formData.template === 'abertura_filial' && (
              <label className="flex items-center gap-2 text-sm cursor-pointer pt-1">
                <input
                  type="checkbox"
                  checked={formData.consolidarContrato}
                  onChange={(e) => setFormData((p) => ({ ...p, consolidarContrato: e.target.checked }))}
                  className="h-4 w-4 accent-[#0B1F40]"
                />
                <span>Consolidar cláusulas do Contrato Social neste instrumento</span>
              </label>
            )}
          </section>

          {/* Card 3: Quadro de Sócios / Signatários */}
          {showPartnersSection ? (
            <section className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-extrabold text-[#0B1F40] dark:text-[#F1F3F8]">
                {isServiceContract
                  ? `3. Sócios da Contratada e Assinaturas (${formData.socios.length} sócio(s) + Tomador)`
                  : `3. Quadro Societário e Assinaturas (${formData.socios.length})`}
              </h3>
              <button
                type="button"
                onClick={handleAddPartner}
                className="inline-flex items-center gap-1 rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F1F3F9] dark:bg-[#17263F] px-3 py-1.5 text-xs font-bold cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" />
                Adicionar sócio
              </button>
            </div>

            <div className="space-y-3">
              {formData.socios.map((partner, idx) => (
                <div
                  key={partner.id}
                  className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA]/70 dark:bg-[#0D192D] p-3 space-y-2.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-extrabold uppercase tracking-wider text-[#8C6A12] dark:text-[#D4A437]">
                      {isServiceContract
                        ? `Sócio(a) da Contratada #${idx + 1}`
                        : `Sócio / Signatário #${idx + 1}`}
                    </span>
                    {formData.socios.length > 1 && (
                      <button
                        type="button"
                        onClick={() => handleRemovePartner(partner.id)}
                        className="text-xs font-bold text-[#B03A2E] dark:text-[#F07B6E] hover:underline cursor-pointer"
                      >
                        Remover
                      </button>
                    )}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                    <label className="sm:col-span-2 block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
                      Nome completo
                      <input
                        value={partner.nome}
                        onChange={(e) => updatePartner(partner.id, { nome: e.target.value })}
                        placeholder="Ex.: Maria Silva"
                        className="mt-1 w-full rounded-lg border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#0A1424] px-2.5 py-1.5 text-sm font-normal"
                      />
                    </label>
                    <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
                      CPF
                      <input
                        inputMode="numeric"
                        maxLength={14}
                        value={partner.cpf}
                        onChange={(e) => updatePartner(partner.id, { cpf: formatCpf(e.target.value) })}
                        placeholder="000.000.000-00"
                        className="mt-1 w-full rounded-lg border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#0A1424] px-2.5 py-1.5 text-sm font-normal font-mono-num"
                      />
                    </label>
                  </div>

                  <div className={`grid grid-cols-1 ${isServiceContract ? 'sm:grid-cols-2' : 'sm:grid-cols-4'} gap-2.5`}>
                    <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
                      Estado civil
                      <input
                        value={partner.estadoCivil}
                        onChange={(e) => updatePartner(partner.id, { estadoCivil: e.target.value })}
                        className="mt-1 w-full rounded-lg border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#0A1424] px-2.5 py-1.5 text-sm font-normal"
                      />
                    </label>
                    <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
                      Profissão
                      <input
                        value={partner.profissao}
                        onChange={(e) => updatePartner(partner.id, { profissao: e.target.value })}
                        className="mt-1 w-full rounded-lg border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#0A1424] px-2.5 py-1.5 text-sm font-normal"
                      />
                    </label>
                    {!isServiceContract && (
                      <>
                        <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
                          Quotas
                          <input
                            type="number"
                            min="0"
                            value={partner.quotas}
                            onChange={(e) => {
                              const q = Number(e.target.value) || 0;
                              updatePartner(partner.id, {
                                quotas: q,
                                valorQuotas: q * (Number(formData.valorQuota) || 1),
                              });
                            }}
                            className="mt-1 w-full rounded-lg border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#0A1424] px-2.5 py-1.5 text-sm font-normal font-mono-num"
                          />
                        </label>
                        <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
                          Participação (%)
                          <input
                            type="number"
                            min="0"
                            max="100"
                            step="0.01"
                            value={partner.percentual}
                            onChange={(e) => updatePartner(partner.id, { percentual: Number(e.target.value) || 0 })}
                            className="mt-1 w-full rounded-lg border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#0A1424] px-2.5 py-1.5 text-sm font-normal font-mono-num"
                          />
                        </label>
                      </>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                    <label className="inline-flex items-center gap-2 text-xs font-bold cursor-pointer">
                      <input
                        type="checkbox"
                        checked={partner.administrador}
                        onChange={(e) => updatePartner(partner.id, { administrador: e.target.checked })}
                        className="h-3.5 w-3.5 accent-[#0B1F40]"
                      />
                      <span>Sócio(a) Administrador(a)</span>
                    </label>

                    {(formData.template === 'socios' ||
                      formData.template === 'cessao_quotas' ||
                      (supportsMultiAlterations && hasAlteration('socios'))) && (
                      <select
                        aria-label={`Situação do sócio ${idx + 1}`}
                        value={partner.acao}
                        onChange={(e) =>
                          updatePartner(partner.id, {
                            acao: e.target.value as ContractPartnerInput['acao'],
                          })
                        }
                        className="rounded-lg border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#0A1424] px-2.5 py-1 text-xs font-bold"
                      >
                        <option value="remanescente">Permanece na sociedade</option>
                        <option value="ingressante">Ingressante / Cessionário</option>
                        <option value="retirante">Retirante / Cedente</option>
                      </select>
                    )}
                  </div>
                </div>
              ))}
            </div>

            <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3] pt-1">
              Disposições / observações adicionais (opcional)
              <textarea
                rows={2}
                value={formData.observacoesAdicionais}
                onChange={(e) => setFormData((p) => ({ ...p, observacoesAdicionais: e.target.value }))}
                placeholder="Cláusulas específicas combinadas entre as partes..."
                className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal"
              />
            </label>
          </section>
          ) : (
          <section className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] p-4 space-y-3">
            <h3 className="text-sm font-extrabold text-[#0B1F40] dark:text-[#F1F3F8]">
              3. Representante da outra parte e disposições finais
            </h3>
            {formData.template !== 'procuracao_empresarial' && (
              <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
                Representante assinante pela outra parte (opcional)
                <input
                  value={formData.contraparteRepresentante || ''}
                  onChange={(e) => setFormData((p) => ({ ...p, contraparteRepresentante: e.target.value }))}
                  placeholder="Nome completo de quem assinará pela contraparte"
                  className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal"
                />
              </label>
            )}
            <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
              Disposições / observações adicionais (opcional)
              <textarea
                rows={2}
                value={formData.observacoesAdicionais}
                onChange={(e) => setFormData((p) => ({ ...p, observacoesAdicionais: e.target.value }))}
                placeholder="Cláusulas específicas combinadas entre as partes..."
                className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal"
              />
            </label>
          </section>
          )}
        </div>

        {/* Live Document Preview + Export & Portal Link Column */}
        <div className="xl:col-span-5 space-y-4 xl:sticky xl:top-4">
          <section className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] overflow-hidden shadow-xs">
            {/* Document Action Toolbar */}
            <div className="border-b border-[#E0E4EC] dark:border-[#22314D] bg-[#F8FAFD] dark:bg-[#0D192D] p-3.5 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-extrabold uppercase tracking-wider text-[#8C6A12] dark:text-[#D4A437] font-mono-num">
                  Pré-visualização · {builtDoc.numeroContrato}
                </span>
                <span className="text-xs text-[#4B5A73] dark:text-[#B3BFD3]">
                  {builtDoc.meta.shortLabel}
                </span>
              </div>

              <DocumentSigningOptionsPanel
                company={selectedClient}
                provider={state.config.prest}
                value={signingSelection}
                onChange={setSigningSelection}
                onQuickSaveManualSignature={handleQuickSaveManualSignature}
                onCertificatesLoaded={setHostedCerts}
                title="Assinatura ao finalizar o contrato"
                compact
                testIdPrefix="contract-signing"
                onNotify={onNotify}
              />

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleSaveForSignature}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#0B1F40] dark:bg-[#D4A437] text-white dark:text-[#1A1305] px-3 py-2 text-xs font-bold hover:brightness-110 transition cursor-pointer whitespace-nowrap"
                >
                  <FileSignature className="h-3.5 w-3.5" />
                  Salvar p/ assinatura
                </button>
                {onPreviewFile && (
                  <button
                    type="button"
                    disabled={busyAction !== null}
                    data-testid="contract-generator-preview-pdf-btn"
                    onClick={() => void handleDownloadPdf(true)}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-[#0284C7]/40 bg-[#F0F9FF] dark:bg-[#0284C7]/15 px-3 py-2 text-xs font-bold text-[#0369A1] dark:text-[#7DD3FC] hover:brightness-95 transition cursor-pointer whitespace-nowrap disabled:opacity-60"
                  >
                    <Eye className="h-3.5 w-3.5" />
                    {busyAction === 'pdf' ? 'Gerando...' : 'Visualizar PDF'}
                  </button>
                )}
                <button
                  type="button"
                  disabled={busyAction !== null}
                  onClick={() => void handleDownloadPdf(false)}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] px-3 py-2 text-xs font-bold text-[#0B1F40] dark:text-[#F1F3F8] hover:bg-[#F1F3F9] dark:hover:bg-[#17263F] transition cursor-pointer whitespace-nowrap disabled:opacity-60"
                >
                  <Download className="h-3.5 w-3.5" />
                  {busyAction === 'pdf' ? 'Gerando...' : 'Baixar PDF'}
                </button>
                <button
                  type="button"
                  disabled={busyAction !== null}
                  onClick={handleDownloadDoc}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] px-3 py-2 text-xs font-bold text-[#0B1F40] dark:text-[#F1F3F8] hover:bg-[#F1F3F9] dark:hover:bg-[#17263F] transition cursor-pointer whitespace-nowrap disabled:opacity-60"
                >
                  <FileText className="h-3.5 w-3.5" />
                  {busyAction === 'doc' ? 'Gerando...' : 'Baixar DOC'}
                </button>
                <button
                  type="button"
                  disabled={busyAction !== null || !formData.clientId}
                  onClick={handleSendToClientArea}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#0E7A4F] text-white px-3 py-2 text-xs font-bold hover:brightness-110 transition cursor-pointer whitespace-nowrap disabled:opacity-50"
                >
                  <Send className="h-3.5 w-3.5" />
                  {busyAction === 'send' ? 'Enviando...' : 'Enviar p/ Área do Cliente'}
                </button>
              </div>
            </div>

            {/* Client Area Shareable Access Link Box */}
            {selectedClient && (
              <div className="border-b border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3.5 py-2.5 text-xs">
                {clientPortalReady ? (
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="font-bold text-[#0E7A4F] dark:text-[#4CC38A]">
                        Link da Área do Cliente liberado após aceite do contador
                      </div>
                      <div className="truncate font-mono-num text-[11px] text-[#4B5A73] dark:text-[#B3BFD3]">
                        {clientPortalUrl}
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={handleCopyPortalLink}
                        className="inline-flex items-center gap-1 rounded-lg border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] px-2.5 py-1 font-bold cursor-pointer"
                      >
                        <Copy className="h-3 w-3" />
                        Copiar link
                      </button>
                      {buildWhatsAppUrl(
                        selectedClient.tel,
                        buildPortalInviteMessage(
                          selectedClient.nome,
                          clientPortalUrl,
                          state.config.prest.nome,
                          resolvedAccountant.nome,
                        ),
                      ) && (
                        <a
                          href={
                            buildWhatsAppUrl(
                              selectedClient.tel,
                              buildPortalInviteMessage(
                                selectedClient.nome,
                                clientPortalUrl,
                                state.config.prest.nome,
                                resolvedAccountant.nome,
                              ),
                            ) || '#'
                          }
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 rounded-lg bg-[#0E7A4F] text-white px-2.5 py-1 font-bold"
                        >
                          WhatsApp
                          <ExternalLink className="h-3 w-3" />
                        </a>
                      )}
                    </div>
                  </div>
                ) : (
                  <span className="text-[#4B5A73] dark:text-[#B3BFD3]">
                    Portal de <strong>{selectedClient.nome}</strong> aguardando aprovação em Clientes → Acessos ao portal para gerar o link externo.
                  </span>
                )}
              </div>
            )}

            {/* Document Visual Sheet */}
            <div className="p-5 max-h-[680px] overflow-y-auto space-y-4 text-xs leading-relaxed text-[#0B1F40] dark:text-[#E8EDF7]">
              <div className="rounded-lg bg-[#F4F6FA] dark:bg-[#0D192D] border border-[#E0E4EC] dark:border-[#22314D] border-b-2 border-b-[#D4A437] p-3 text-center">
                <div className="font-extrabold text-sm text-[#0B1F40] dark:text-[#F1F3F8]">
                  {builtDoc.legalTitle}
                </div>
                <div className="mt-1 font-bold text-[#8C6A12] dark:text-[#D4A437]">
                  {builtDoc.subtitle}
                </div>
              </div>

              <p className="whitespace-pre-line text-justify">{builtDoc.preamble}</p>

              <div className="space-y-3">
                {builtDoc.clauses.map((clause, idx) => (
                  <div key={idx} className="space-y-1">
                    <div className="font-extrabold text-[#0B1F40] dark:text-[#D4A437]">
                      {clause.numero} — {clause.titulo}
                    </div>
                    <p className="whitespace-pre-line text-justify">{clause.conteudo}</p>
                  </div>
                ))}
              </div>

              <p className="text-justify">{builtDoc.closing}</p>
              <p className="text-center font-bold pt-2">{builtDoc.cityAndDate}</p>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-4">
                {builtDoc.signatures.map((sig, i) => (
                  <div
                    key={i}
                    className="border-t border-[#0B1F40] dark:border-[#B3BFD3] pt-1.5 text-center"
                  >
                    <div className="font-extrabold text-[11px]">{sig.nome}</div>
                    <div className="text-[10px] text-[#4B5A73] dark:text-[#B3BFD3]">{sig.sub}</div>
                  </div>
                ))}
              </div>
            </div>
          </section>
        </div>
      </div>

      {/* 3. Saved Generated Contracts History */}
      <section className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] overflow-hidden">
        <div className="px-4 py-3 border-b border-[#E0E4EC] dark:border-[#22314D] flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-extrabold text-[#0B1F40] dark:text-[#F1F3F8]">
            Contratos societários salvos ({savedContracts.length})
          </h3>
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="search"
              placeholder="Buscar por número ou cliente..."
              value={histSearch}
              onChange={(e) => setHistSearch(e.target.value)}
              className="rounded-lg border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-2.5 py-1 text-xs"
            />
            <select
              aria-label="Filtrar contratos por modelo"
              value={histFilterTemplate}
              onChange={(e) => setHistFilterTemplate(e.target.value)}
              className="rounded-lg border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-2.5 py-1 text-xs"
            >
              <option value="">Todos os modelos</option>
              {CONTRACT_TEMPLATES.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.shortLabel}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="overflow-x-auto">
          {savedContracts.length > 0 ? (
            <table className="w-full text-sm border-collapse min-w-[740px]">
              <thead>
                <tr className="bg-[#F1F3F9] dark:bg-[#17263F] text-left text-xs font-bold uppercase tracking-wider text-[#4B5A73] dark:text-[#B3BFD3]">
                  <th className="px-4 py-2.5">Nº / Data</th>
                  <th className="px-4 py-2.5">Modelo</th>
                  <th className="px-4 py-2.5">Empresa / Cliente</th>
                  <th className="px-4 py-2.5">Contador (CRC)</th>
                  <th className="px-4 py-2.5">Situação</th>
                  <th className="px-4 py-2.5 text-right">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E0E4EC] dark:divide-[#22314D]">
                {savedContracts.map((rec) => {
                  const st = CONTRACT_STATUS_MAP[rec.status];
                  const tpl = getContractTemplateMeta(rec.template);
                  return (
                    <tr key={rec.id} className="hover:bg-[#F1F3F9]/60 dark:hover:bg-[#17263F]/60">
                      <td className="px-4 py-2.5 font-mono-num">
                        <div className="font-bold">{rec.numero}</div>
                        <div className="text-xs text-[#4B5A73] dark:text-[#B3BFD3]">
                          {formatDate(rec.createdAt)}
                        </div>
                      </td>
                      <td className="px-4 py-2.5 font-semibold">{tpl.shortLabel}</td>
                      <td className="px-4 py-2.5 font-bold">{rec.clientName}</td>
                      <td className="px-4 py-2.5 text-xs">
                        <div>{rec.accountantName}</div>
                        <div className="font-mono-num text-[#4B5A73] dark:text-[#B3BFD3]">
                          {rec.accountantCrc}
                        </div>
                      </td>
                      <td className="px-4 py-2.5">
                        <StatusLabel
                          tone={st.tone}
                          label={
                            rec.status !== 'assinado' &&
                            rec.assinaturaDigital?.status === 'pendente_assinatura'
                              ? 'Assinatura solicitada'
                              : st.label
                          }
                          showCheck={rec.status === 'assinado'}
                        />
                        {rec.status === 'assinado' && rec.assinaturaDigital ? (
                          <div className="text-[11px] text-[#4B5A73] dark:text-[#B3BFD3] mt-0.5 space-y-0.5">
                            <div className="font-semibold text-[#0B1F40] dark:text-[#E6EEF7]">
                              {rec.assinaturaDigital.signatarioNome}
                            </div>
                            <div className="font-mono-num text-[10px]">
                              {formatSignatureTimestampBr(rec.assinaturaDigital.assinadoEmIso)} · IP{' '}
                              {rec.assinaturaDigital.signatarioIp}
                            </div>
                            <div className="font-mono-num text-[10px] text-[#0E7A4F] dark:text-[#5AD3A0]">
                              {rec.assinaturaDigital.protocolo} · Auditoria vinculada
                            </div>
                          </div>
                        ) : rec.assinaturaDigital?.status === 'pendente_assinatura' ? (
                          <div className="text-[11px] text-[#4B5A73] dark:text-[#B3BFD3] mt-0.5 font-mono-num">
                            {rec.assinaturaDigital.protocolo} · {rec.assinaturaDigital.signatarioNome}
                          </div>
                        ) : rec.assinanteCliente ? (
                          <div className="text-[11px] text-[#4B5A73] dark:text-[#B3BFD3] mt-0.5">
                            {rec.assinanteCliente} (
                            {formatDate(rec.assinadoPorClienteEm || rec.assinadoPorContadorEm)})
                          </div>
                        ) : null}
                      </td>
                      <td className="px-4 py-2.5 text-right whitespace-nowrap space-x-2">
                        {onPreviewFile && (
                          <button
                            type="button"
                            onClick={() => void handlePreviewSavedRecordPdf(rec)}
                            className="text-xs font-bold text-[#0369A1] dark:text-[#7DD3FC] hover:underline cursor-pointer"
                          >
                            Visualizar PDF
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => handleLoadRecord(rec)}
                          className="text-xs font-bold text-[#8C6A12] dark:text-[#D4A437] hover:underline cursor-pointer"
                        >
                          Editar
                        </button>
                        {rec.status !== 'assinado' && (
                          <>
                            <button
                              type="button"
                              onClick={() => handleOpenCertSignContract(rec)}
                              className="text-xs font-extrabold text-[#0E7A6D] dark:text-[#2DD4BF] hover:underline cursor-pointer"
                            >
                              Assinar A1 / A3
                            </button>
                            <button
                              type="button"
                              onClick={() => setRequestSigTarget(rec)}
                              className="text-xs font-bold text-[#0B4A58] dark:text-[#58C4DC] hover:underline cursor-pointer"
                            >
                              {rec.assinaturaDigital?.status === 'pendente_assinatura'
                                ? 'Reenviar solicitação'
                                : 'Solicitar assinatura'}
                            </button>
                            <button
                              type="button"
                              onClick={() => setSignModalTarget(rec)}
                              className="text-xs font-bold text-[#0E7A4F] dark:text-[#4CC38A] hover:underline cursor-pointer"
                            >
                              Aceite eletrônico
                            </button>
                          </>
                        )}
                        {rec.status === 'assinado' && rec.assinaturaDigital && (
                          <button
                            type="button"
                            onClick={() => setAuditModalTarget(rec)}
                            className="text-xs font-bold text-[#0E7A4F] dark:text-[#5AD3A0] hover:underline cursor-pointer"
                          >
                            Auditoria
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={async () => {
                            const acc = resolveDocumentAccountant(state, rec.accountantId);
                            const docBuilt = buildContractDocument(
                              rec.formData,
                              acc,
                              state.config.prest,
                              rec.numero,
                            );
                            const { blob, filename } = await generateContractPdf(
                              docBuilt,
                              acc,
                              state.config.prest,
                              rec.status === 'assinado'
                                ? {
                                    signedBy: rec.assinanteCliente,
                                    signedAt:
                                      rec.assinadoPorClienteEm || rec.assinadoPorContadorEm,
                                    signedTimestampIso: rec.assinaturaDigital?.assinadoEmIso,
                                    signerIp: rec.assinaturaDigital?.signatarioIp,
                                    protocolo: rec.assinaturaDigital?.protocolo,
                                    hashSha256: rec.assinaturaDigital?.hashSha256,
                                  }
                                : undefined,
                            );
                            await triggerDownload(filename, blob);
                          }}
                          className="text-xs font-bold text-[#0B1F40] dark:text-[#7FA6EB] hover:underline cursor-pointer"
                        >
                          PDF
                        </button>
                        {canDelete && (
                          <button
                            type="button"
                            aria-label={`Excluir contrato ${rec.numero}`}
                            onClick={() =>
                              setDeleteTarget({
                                label: `Excluir o contrato salvo "${rec.numero}" (${rec.clientName})?`,
                                onConfirm: () => {
                                  onUpdateState(
                                    (prev) => ({
                                      ...prev,
                                      generatedContracts: (prev.generatedContracts || []).filter(
                                        (item) => item.id !== rec.id,
                                      ),
                                    }),
                                    `Excluiu contrato salvo ${rec.numero}`,
                                  );
                                  if (editingRecordId === rec.id) setEditingRecordId(null);
                                  setDeleteTarget(null);
                                  onNotify('Contrato removido.', true);
                                },
                              })
                            }
                            className="p-1 rounded-lg text-[#B03A2E] dark:text-[#F07B6E] hover:bg-[#F1F3F9] dark:hover:bg-[#17263F] cursor-pointer align-middle"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          ) : (
            <div className="p-6 text-center text-sm text-[#4B5A73] dark:text-[#B3BFD3]">
              Nenhum contrato salvo ainda. Selecione um modelo acima e clique em “Salvar p/ assinatura” ou “Enviar p/ Área do Cliente”.
            </div>
          )}
        </div>
      </section>

      <RequestSignatureModal
        open={Boolean(requestSigTarget)}
        context={toSignatureContext(requestSigTarget)}
        onClose={() => setRequestSigTarget(null)}
        onSubmit={handleRequestDigitalSignature}
      />

      <CompleteSignatureModal
        open={Boolean(signModalTarget)}
        context={toSignatureContext(signModalTarget)}
        busy={sigBusy}
        onClose={() => setSignModalTarget(null)}
        onConfirm={handleConfirmDigitalSignature}
      />

      <SignatureAuditDetailModal
        open={Boolean(auditModalTarget)}
        context={toSignatureContext(auditModalTarget)}
        onClose={() => setAuditModalTarget(null)}
        onDownloadAuditPdf={() =>
          auditModalTarget ? handleDownloadAuditPdf(auditModalTarget) : undefined
        }
        onCopySummary={async (text) => {
          try {
            await navigator.clipboard.writeText(text);
            onNotify('Evidências da assinatura digital copiadas.', true);
          } catch {
            onNotify('Não foi possível copiar automaticamente.');
          }
        }}
      />

      <DocumentSignerModal
        open={certSignModal.open}
        state={state}
        target={certSignModal.target}
        initialMode="a1"
        onClose={() => setCertSignModal({ open: false, record: null, target: null })}
        onCompleted={handleContractCertSigned}
        onSaveA3Placement={(saved) =>
          onUpdateState(
            (prev) => persistA3PlacementInState(prev, saved),
            `Salvou coordenadas da assinatura A3 (Pág. ${saved.page} · X ${Math.round(saved.xPercent)}% · Y ${Math.round(saved.yPercent)}%)`,
          )
        }
        onNotify={onNotify}
      />

      <ConfirmDeleteModal
        open={Boolean(deleteTarget)}
        description={deleteTarget?.label}
        onConfirm={() => deleteTarget?.onConfirm()}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
