import { FormEvent, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Copy,
  Download,
  Eye,
  FileEdit,
  FileText,
  Pencil,
  Plus,
  Search,
  Send,
  Sparkles,
  Trash2,
  XCircle,
} from 'lucide-react';
import {
  AppState,
  Client,
  CommercialQuote,
  HostedA1CertificateMeta,
  PixKeyType,
  QuoteLineItem,
  QuoteStatus,
  StructuredAddress,
} from '../types/apex';
import { resolveDocumentAccountant } from '../utils/accountants';
import {
  createEmptyAddress,
  formatStructuredAddress,
  hasStructuredAddressData,
  normalizeStructuredAddress,
  resolveAddressForEdit,
} from '../utils/address';
import {
  BUSINESS_NICHES,
  BusinessNicheId,
  detectCompanyNiche,
  getPixKeyTypeLabel,
  getQuoteDescriptionTemplates,
  isPixPaymentMethod,
  normalizePixKeyType,
  QuoteDescriptionTemplate,
  resolvePixKeyForType,
} from '../utils/documentTemplates';
import { PAYMENT_METHODS } from '../utils/finance';
import { resolveCompanyCustomersForCompany } from '../utils/companyCustomers';
import { brl, formatDate, todayIso, uid } from '../utils/format';
import { generateCommercialQuotePdf } from '../utils/quotePdf';
import {
  CommercialDocumentModelId,
  loadSavedCommercialAccentColor,
  loadSavedCommercialDocumentModel,
  normalizeCommercialDocumentModelId,
  normalizeCustomAccentHex,
  saveCommercialAccentColor,
  saveCommercialDocumentModel,
} from '../utils/receiptModels';
import {
  buildClientAreaQuotePayload,
  buildQuoteSummaryStats,
  calculateQuoteTotals,
  computeQuoteValidUntil,
  nextQuoteNumber,
  normalizeSelectableQuoteStatus,
  PRIMARY_QUOTE_STATUS_OPTIONS,
  QUOTE_STATUS_LABELS,
  resolveEffectiveQuoteStatus,
} from '../utils/quotes';
import {
  detectDocumentKind,
  detectPhoneKind,
  formatBrPhone,
  formatCpfOrCnpj,
} from '../utils/brDocuments';
import { lookupCnpjReceitaFederal } from '../utils/receitaFederal';
import { storeUploadedBlob, triggerDownload } from '../utils/storage';
import {
  applyDocumentFinalizationSignatures,
  DocumentSigningSelection,
} from '../utils/documentSignaturePipeline';
import { useSigningUser } from '../contexts/SigningUserContext';
import { resolveDocumentManualSignature } from '../utils/userManualSignature';
import { AddressFields } from './AddressFields';
import {
  DocumentFinalizeSignModal,
  DocumentSigningOptionsPanel,
} from './DocumentSigningOptionsPanel';
import { CommercialDocumentModelStudio } from './ReceiptModelPreviewCard';
import { PreviewTarget } from './FilePreviewModal';
import { TypedDocumentInput, TypedPhoneInput } from './MaskedInputs';
import { ConfirmDeleteModal, Modal } from './Modal';
import { PaymentMethodField } from './PaymentMethodField';
import { KpiCard } from './StatusBadge';
import { VoiceFormButton } from './VoiceFormButton';
import type { VoiceAppliedResult, VoiceFormContext } from '../types/voiceForm';
import { buildClientEntityRecords } from '../utils/voiceFormEngine';

const QUOTE_BADGE_STYLES: Record<
  QuoteStatus,
  { container: string; dot: string; Icon: typeof Clock }
> = {
  pendente: {
    container:
      'bg-[#FEF3C7] dark:bg-[#3A2B0A] text-[#92400E] dark:text-[#FCD34D] border-[#F59E0B]/45',
    dot: 'bg-[#D97706] dark:bg-[#FBBF24]',
    Icon: Clock,
  },
  enviado: {
    container:
      'bg-[#FEF3C7] dark:bg-[#3A2B0A] text-[#92400E] dark:text-[#FCD34D] border-[#F59E0B]/45',
    dot: 'bg-[#D97706] dark:bg-[#FBBF24]',
    Icon: Clock,
  },
  aprovado: {
    container:
      'bg-[#DCFCE7] dark:bg-[#0D3324] text-[#0E7A4F] dark:text-[#4CC38A] border-[#10B981]/45',
    dot: 'bg-[#0E7A4F] dark:bg-[#4CC38A]',
    Icon: CheckCircle2,
  },
  cancelado: {
    container:
      'bg-[#FEE2E2] dark:bg-[#3B1518] text-[#B03A2E] dark:text-[#F87171] border-[#EF4444]/45',
    dot: 'bg-[#B03A2E] dark:bg-[#F87171]',
    Icon: XCircle,
  },
  recusado: {
    container:
      'bg-[#FEE2E2] dark:bg-[#3B1518] text-[#B03A2E] dark:text-[#F87171] border-[#EF4444]/45',
    dot: 'bg-[#B03A2E] dark:bg-[#F87171]',
    Icon: XCircle,
  },
  expirado: {
    container:
      'bg-[#FFEDD5] dark:bg-[#3B1E0E] text-[#C2410C] dark:text-[#FB923C] border-[#F97316]/45',
    dot: 'bg-[#EA580C] dark:bg-[#FB923C]',
    Icon: AlertCircle,
  },
  rascunho: {
    container:
      'bg-[#F1F5F9] dark:bg-[#1E293B] text-[#475569] dark:text-[#CBD5E1] border-[#94A3B8]/45',
    dot: 'bg-[#64748B] dark:bg-[#94A3B8]',
    Icon: FileEdit,
  },
};

function QuoteStatusBadge({ status }: { status: QuoteStatus }) {
  const style = QUOTE_BADGE_STYLES[status] || QUOTE_BADGE_STYLES.pendente;
  const Icon = style.Icon;
  return (
    <span
      data-testid="quote-status-badge"
      data-status={status}
      className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-[11px] font-extrabold tracking-wide whitespace-nowrap ${style.container}`}
    >
      <Icon className="h-3 w-3 shrink-0" aria-hidden="true" />
      <span>{QUOTE_STATUS_LABELS[status]}</span>
    </span>
  );
}

interface QuotesWorkspaceProps {
  state: AppState;
  activeClientId?: string;
  /** When set, quotes are issued ON BEHALF OF this client company (Portal / Área do Cliente). */
  issuerClient?: Client;
  /** Allows administrators to send office quotes directly into the linked client's Area/Portal. */
  canSendToClientArea?: boolean;
  canDelete?: boolean;
  readOnly?: boolean;
  actorName?: string;
  onUpdateState?: (updater: (prev: AppState) => AppState, auditAction?: string) => void;
  onPreviewFile?: (target: PreviewTarget) => void;
  onNotify: (msg: string, isOk?: boolean) => void;
}

const createEmptyLine = (): QuoteLineItem => ({
  id: uid(),
  descricao: '',
  quantidade: 1,
  valorUnitario: 0,
});

export function QuotesWorkspace({
  state,
  activeClientId,
  issuerClient,
  canSendToClientArea = true,
  canDelete = true,
  readOnly = false,
  actorName = 'Equipe',
  onUpdateState,
  onPreviewFile,
  onNotify,
}: QuotesWorkspaceProps) {
  const today = todayIso();
  const {
    currentUser: signingUser,
    isInternalOfficeUser,
    onRecordDocumentSigningAudit,
  } = useSigningUser();
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'' | QuoteStatus>('');
  const [pdfVariant, setPdfVariant] = useState<CommercialDocumentModelId>(() =>
    state.config.prest.receiptModel
      ? normalizeCommercialDocumentModelId(state.config.prest.receiptModel)
      : loadSavedCommercialDocumentModel('padrao'),
  );
  const [customAccentHex, setCustomAccentHex] = useState<string | undefined>(() =>
    normalizeCustomAccentHex(state.config.prest.receiptAccentColor) ??
    loadSavedCommercialAccentColor(),
  );
  useEffect(() => {
    saveCommercialDocumentModel(pdfVariant);
  }, [pdfVariant]);
  useEffect(() => {
    saveCommercialAccentColor(customAccentHex);
  }, [customAccentHex]);
  useEffect(() => {
    if (state.config.prest.receiptModel) {
      setPdfVariant(normalizeCommercialDocumentModelId(state.config.prest.receiptModel));
    }
  }, [state.config.prest.receiptModel]);
  useEffect(() => {
    setCustomAccentHex(
      normalizeCustomAccentHex(state.config.prest.receiptAccentColor) ??
        loadSavedCommercialAccentColor(),
    );
  }, [state.config.prest.receiptAccentColor]);
  const [modalOpen, setModalOpen] = useState(false);
  const [editingQuote, setEditingQuote] = useState<CommercialQuote | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<CommercialQuote | null>(null);
  const [sendTargetQuote, setSendTargetQuote] = useState<CommercialQuote | null>(null);
  const [sendPickerClientId, setSendPickerClientId] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [hostedCerts, setHostedCerts] = useState<HostedA1CertificateMeta[]>([]);
  const [signingSelection, setSigningSelection] = useState<DocumentSigningSelection>({
    useManualSignature: false,
    useDigitalCertificate: false,
    certificateId: '',
  });
  const [pendingPdfAction, setPendingPdfAction] = useState<{
    quote: CommercialQuote;
    mode: 'preview' | 'download';
  } | null>(null);

  // Form fields
  const [selectedClientId, setSelectedClientId] = useState('');
  const [destNome, setDestNome] = useState('');
  const [destDocType, setDestDocType] = useState<'cnpj' | 'cpf'>('cnpj');
  const [destDoc, setDestDoc] = useState('');
  const [destPhoneKind, setDestPhoneKind] = useState<'celular' | 'fixo'>('celular');
  const [destTel, setDestTel] = useState('');
  const [destRfbLoading, setDestRfbLoading] = useState(false);
  const [destEmail, setDestEmail] = useState('');
  const [destAddr, setDestAddr] = useState<StructuredAddress>(createEmptyAddress);
  const [selectedNiche, setSelectedNiche] = useState<BusinessNicheId>('contabilidade');
  const [titulo, setTitulo] = useState('');
  const [itens, setItens] = useState<QuoteLineItem[]>([createEmptyLine()]);
  const [desconto, setDesconto] = useState('0');
  const [validadeDias, setValidadeDias] = useState('15');
  const [dataEmissao, setDataEmissao] = useState(today);
  const [formaPagamento, setFormaPagamento] = useState<string>(PAYMENT_METHODS[0] || 'Pix');
  const [pixTipo, setPixTipo] = useState<PixKeyType>(() =>
    normalizePixKeyType((issuerClient || state.config.prest).pixTipo || 'cnpj'),
  );
  const [pixChave, setPixChave] = useState('');
  const [prazoEntrega, setPrazoEntrega] = useState('');
  const [condicoesPagamento, setCondicoesPagamento] = useState(
    'Pagamento via Pix ou boleto conforme aprovação da proposta.',
  );
  const [observacoes, setObservacoes] = useState('');
  const [status, setStatus] = useState<QuoteStatus>('rascunho');
  const [sendImmediately, setSendImmediately] = useState(false);

  const allowClientAreaDelivery = !issuerClient && canSendToClientArea && !readOnly && Boolean(onUpdateState);

  const scopedQuotes = useMemo(() => {
    const all = state.quotes || [];
    if (issuerClient) {
      return all.filter((q) => q.issuerClientId === issuerClient.id);
    }
    const officeQuotes = all.filter((q) => !q.issuerClientId);
    if (activeClientId) {
      return officeQuotes.filter((q) => q.cli === activeClientId);
    }
    return officeQuotes;
  }, [state.quotes, issuerClient, activeClientId]);

  const stats = useMemo(
    () => buildQuoteSummaryStats(scopedQuotes, today),
    [scopedQuotes, today],
  );

  const filteredQuotes = useMemo(() => {
    const q = search.trim().toLowerCase();
    return [...scopedQuotes]
      .filter((item) => {
        const eff = resolveEffectiveQuoteStatus(item, today);
        const normalizedEff = normalizeSelectableQuoteStatus(eff);
        if (statusFilter && eff !== statusFilter && normalizedEff !== statusFilter) return false;
        if (!q) return true;
        return `${item.numero} ${item.destinatarioNome} ${item.destinatarioDoc || ''} ${item.titulo}`
          .toLowerCase()
          .includes(q);
      })
      .sort((a, b) => b.criadoEm - a.criadoEm);
  }, [scopedQuotes, search, statusFilter, today]);

  const draftTotals = useMemo(
    () => calculateQuoteTotals(itens, Number(desconto) || 0),
    [itens, desconto],
  );

  const selectedClientForTemplates = useMemo(
    () =>
      issuerClient ||
      (selectedClientId ? state.c.find((c) => c.id === selectedClientId) : undefined) ||
      (activeClientId ? state.c.find((c) => c.id === activeClientId) : undefined),
    [issuerClient, selectedClientId, activeClientId, state.c],
  );

  const quoteTemplates = useMemo(
    () => getQuoteDescriptionTemplates(selectedNiche, selectedClientForTemplates?.nome),
    [selectedNiche, selectedClientForTemplates?.nome],
  );

  const handleApplyQuoteTemplate = (tpl: QuoteDescriptionTemplate) => {
    setTitulo(tpl.titulo);
    setItens(
      tpl.itens.map((it) => ({
        id: uid(),
        descricao: it.descricao,
        quantidade: it.quantidade,
        valorUnitario: it.valorUnitario,
      })),
    );
  };

  const openCreateModal = () => {
    setEditingQuote(null);
    const defaultClient =
      !issuerClient && activeClientId
        ? state.c.find((c) => c.id === activeClientId)
        : undefined;
    const detectedNiche = detectCompanyNiche(
      issuerClient || defaultClient,
      issuerClient ? 'servicos_gerais' : 'contabilidade',
    );
    setSelectedNiche(detectedNiche);
    setSelectedClientId(defaultClient?.id || '');
    setDestNome(defaultClient?.nome || '');
    setDestDocType(detectDocumentKind(defaultClient?.doc, 'cnpj'));
    setDestDoc(defaultClient?.doc ? formatCpfOrCnpj(defaultClient.doc) : '');
    const pk = detectPhoneKind(defaultClient?.tel);
    setDestPhoneKind(pk);
    setDestTel(defaultClient?.tel ? formatBrPhone(defaultClient.tel, pk) : '');
    setDestEmail(defaultClient?.email || '');
    setDestAddr(resolveAddressForEdit(defaultClient?.enderecoDetalhado, defaultClient?.end));
    setTitulo('');
    setItens([createEmptyLine()]);
    setDesconto('0');
    setValidadeDias('15');
    setDataEmissao(today);
    setFormaPagamento(PAYMENT_METHODS[0] || 'Pix');
    const pixSource = issuerClient || state.config.prest;
    const defaultPixType = normalizePixKeyType(pixSource.pixTipo || 'cnpj');
    setPixTipo(defaultPixType);
    setPixChave(resolvePixKeyForType(defaultPixType, pixSource).value);
    setPrazoEntrega('');
    setCondicoesPagamento('Pagamento via Pix, transferência ou boleto conforme aprovação.');
    setObservacoes('');
    setStatus('rascunho');
    setSendImmediately(false);
    setModalOpen(true);
  };

  const openEditModal = (quote: CommercialQuote) => {
    setEditingQuote(quote);
    const linked = quote.cli ? state.c.find((c) => c.id === quote.cli) : undefined;
    setSelectedNiche(
      detectCompanyNiche(issuerClient || linked, issuerClient ? 'servicos_gerais' : 'contabilidade'),
    );
    setSelectedClientId(quote.cli || '');
    setDestNome(quote.destinatarioNome);
    setDestDocType(detectDocumentKind(quote.destinatarioDoc, 'cnpj'));
    setDestDoc(quote.destinatarioDoc ? formatCpfOrCnpj(quote.destinatarioDoc) : '');
    const pk = detectPhoneKind(quote.destinatarioTel);
    setDestPhoneKind(pk);
    setDestTel(quote.destinatarioTel ? formatBrPhone(quote.destinatarioTel, pk) : '');
    setDestEmail(quote.destinatarioEmail || '');
    setDestAddr(
      resolveAddressForEdit(quote.destinatarioEnderecoDetalhado, quote.destinatarioEnd),
    );
    setTitulo(quote.titulo);
    setItens(quote.itens.length ? quote.itens.map((i) => ({ ...i })) : [createEmptyLine()]);
    setDesconto(String(quote.desconto || 0));
    setValidadeDias(String(quote.validadeDias || 15));
    setDataEmissao(quote.dataEmissao || today);
    setFormaPagamento(quote.formaPagamento || PAYMENT_METHODS[0] || 'Pix');
    const pixSource = issuerClient || state.config.prest;
    const pt = normalizePixKeyType(quote.pixTipo || pixSource.pixTipo || 'cnpj');
    setPixTipo(pt);
    setPixChave(quote.pixChave ?? resolvePixKeyForType(pt, pixSource).value);
    setPrazoEntrega(quote.prazoEntrega || '');
    setCondicoesPagamento(quote.condicoesPagamento || '');
    setObservacoes(quote.observacoes || '');
    setStatus(normalizeSelectableQuoteStatus(quote.status));
    setSendImmediately(false);
    setModalOpen(true);
  };

  const companyCustomerChoices = useMemo(
    () => (issuerClient ? resolveCompanyCustomersForCompany(state, issuerClient.id) : []),
    [issuerClient, state],
  );

  const handleSelectExistingClient = (cid: string) => {
    setSelectedClientId(cid);
    if (issuerClient) {
      const cust = companyCustomerChoices.find((c) => c.id === cid);
      if (cust) {
        setDestNome(cust.nome);
        setDestDocType(detectDocumentKind(cust.documento, cust.tipoPessoa === 'pf' ? 'cpf' : 'cnpj'));
        setDestDoc(cust.documento ? formatCpfOrCnpj(cust.documento) : '');
        const rawPhone = cust.whatsapp || cust.telefone || '';
        const pk = detectPhoneKind(rawPhone);
        setDestPhoneKind(pk);
        setDestTel(rawPhone ? formatBrPhone(rawPhone, pk) : '');
        setDestEmail(cust.email || '');
        setDestAddr(resolveAddressForEdit(cust.enderecoDetalhado, cust.endereco));
      }
      return;
    }
    const found = state.c.find((c) => c.id === cid);
    if (found) {
      setDestNome(found.nome);
      setDestDocType(detectDocumentKind(found.doc, 'cnpj'));
      setDestDoc(found.doc ? formatCpfOrCnpj(found.doc) : '');
      const pk = detectPhoneKind(found.tel);
      setDestPhoneKind(pk);
      setDestTel(found.tel ? formatBrPhone(found.tel, pk) : '');
      setDestEmail(found.email || '');
      setDestAddr(resolveAddressForEdit(found.enderecoDetalhado, found.end));
      setSelectedNiche(detectCompanyNiche(found, 'contabilidade'));
    }
  };

  const voiceContext = useMemo<VoiceFormContext>(
    () => ({
      moduleId: 'orcamento',
      moduleTitle: 'Orçamentos e Propostas',
      operationLabel: editingQuote
        ? `Edição do orçamento ${editingQuote.numero}`
        : 'Criação de orçamento comercial',
      purpose: 'Preencher proposta comercial ou orçamento com cliente, título, serviço, valor, validade e forma de pagamento.',
      todayIso: today,
      fields: [
        {
          key: 'selectedClientId',
          label: 'Cliente já cadastrado',
          type: 'entity_ref',
          entityGroup: 'clients',
          description: 'Vincule a um cliente cadastrado caso o nome ou CNPJ/CPF corresponda.',
        },
        {
          key: 'destNome',
          label: 'Nome do destinatário / cliente',
          type: 'text',
          required: true,
        },
        {
          key: 'destDoc',
          label: 'CNPJ ou CPF do destinatário',
          type: 'cpf_cnpj',
        },
        {
          key: 'destTel',
          label: 'Telefone / WhatsApp do destinatário',
          type: 'phone',
        },
        {
          key: 'destEmail',
          label: 'E-mail do destinatário',
          type: 'email',
        },
        {
          key: 'titulo',
          label: 'Título do orçamento / proposta',
          type: 'text',
          required: true,
        },
        {
          key: 'itemDescricao',
          label: 'Descrição do serviço / item principal',
          type: 'textarea',
          required: true,
        },
        {
          key: 'itemQuantidade',
          label: 'Quantidade do item principal',
          type: 'number',
        },
        {
          key: 'itemValor',
          label: 'Valor unitário do item principal (R$)',
          type: 'currency',
          required: true,
        },
        {
          key: 'desconto',
          label: 'Desconto (R$)',
          type: 'currency',
        },
        {
          key: 'validadeDias',
          label: 'Validade em dias',
          type: 'number',
        },
        {
          key: 'dataEmissao',
          label: 'Data de emissão',
          type: 'date',
        },
        {
          key: 'formaPagamento',
          label: 'Forma de pagamento',
          type: 'select',
          options: PAYMENT_METHODS.map((m) => ({ value: m, label: m })),
        },
        {
          key: 'prazoEntrega',
          label: 'Prazo de entrega / execução',
          type: 'text',
        },
        {
          key: 'condicoesPagamento',
          label: 'Condições de pagamento',
          type: 'textarea',
        },
        {
          key: 'observacoes',
          label: 'Observações',
          type: 'textarea',
        },
      ],
      currentValues: {
        selectedClientId,
        destNome,
        destDoc,
        destTel,
        destEmail,
        titulo,
        itemDescricao: itens[0]?.descricao || '',
        itemQuantidade: itens[0]?.quantidade ?? 1,
        itemValor: itens[0]?.valorUnitario ?? 0,
        desconto,
        validadeDias,
        dataEmissao,
        formaPagamento,
        prazoEntrega,
        condicoesPagamento,
        observacoes,
      },
      entities: {
        clients: buildClientEntityRecords(state.c),
      },
    }),
    [
      editingQuote,
      today,
      selectedClientId,
      destNome,
      destDoc,
      destTel,
      destEmail,
      titulo,
      itens,
      desconto,
      validadeDias,
      dataEmissao,
      formaPagamento,
      prazoEntrega,
      condicoesPagamento,
      observacoes,
      state.c,
    ],
  );

  const handleApplyVoiceValues = (result: VoiceAppliedResult) => {
    const v = result.nextValues;
    const applied = new Set(result.appliedKeys);

    if (applied.has('selectedClientId')) {
      const cid = String(v.selectedClientId || '');
      if (cid) handleSelectExistingClient(cid);
      else setSelectedClientId('');
    }
    if (applied.has('destNome')) setDestNome(String(v.destNome || ''));
    if (applied.has('destDoc')) {
      const doc = String(v.destDoc || '');
      if (doc) {
        setDestDocType(detectDocumentKind(doc, 'cnpj'));
        setDestDoc(formatCpfOrCnpj(doc));
      } else {
        setDestDoc('');
      }
    }
    if (applied.has('destTel')) {
      const tel = String(v.destTel || '');
      if (tel) {
        const pk = detectPhoneKind(tel);
        setDestPhoneKind(pk);
        setDestTel(formatBrPhone(tel, pk));
      } else {
        setDestTel('');
      }
    }
    if (applied.has('destEmail')) setDestEmail(String(v.destEmail || ''));
    if (applied.has('titulo')) setTitulo(String(v.titulo || ''));

    if (applied.has('itemDescricao') || applied.has('itemQuantidade') || applied.has('itemValor')) {
      setItens((prev) => {
        const list = prev.length ? [...prev] : [createEmptyLine()];
        const first = { ...list[0] };
        if (applied.has('itemDescricao')) first.descricao = String(v.itemDescricao || '');
        if (applied.has('itemQuantidade')) {
          const qty = Number(v.itemQuantidade);
          first.quantidade = Number.isFinite(qty) && qty > 0 ? qty : 1;
        }
        if (applied.has('itemValor')) {
          const val = Number(v.itemValor);
          first.valorUnitario = Number.isFinite(val) && val >= 0 ? val : 0;
        }
        list[0] = first;
        return list;
      });
    }

    if (applied.has('desconto')) setDesconto(String(v.desconto || '0'));
    if (applied.has('validadeDias')) {
      const days = Number(v.validadeDias);
      setValidadeDias(Number.isFinite(days) && days > 0 ? String(Math.round(days)) : '15');
    }
    if (applied.has('dataEmissao')) setDataEmissao(String(v.dataEmissao || today));
    if (applied.has('formaPagamento') && v.formaPagamento) {
      setFormaPagamento(String(v.formaPagamento));
    }
    if (applied.has('prazoEntrega')) setPrazoEntrega(String(v.prazoEntrega || ''));
    if (applied.has('condicoesPagamento')) setCondicoesPagamento(String(v.condicoesPagamento || ''));
    if (applied.has('observacoes')) setObservacoes(String(v.observacoes || ''));
  };

  const handleSavePixToRegistry = (nextType: PixKeyType, nextKey: string) => {
    if (!onUpdateState) return;
    if (issuerClient) {
      onUpdateState(
        (prev) => ({
          ...prev,
          c: prev.c.map((c) =>
            c.id === issuerClient.id
              ? {
                  ...c,
                  pixTipo: nextType,
                  pixChave: nextKey,
                  pixChaves: { ...(c.pixChaves || {}), [nextType]: nextKey },
                }
              : c,
          ),
        }),
        `Salvou chave PIX (${nextType}) no cadastro de ${issuerClient.nome}`,
      );
    } else {
      onUpdateState(
        (prev) => ({
          ...prev,
          config: {
            ...prev.config,
            prest: {
              ...prev.config.prest,
              pixTipo: nextType,
              pixChave: nextKey,
              pixChaves: { ...(prev.config.prest.pixChaves || {}), [nextType]: nextKey },
            },
          },
        }),
        `Salvou chave PIX (${nextType}) no cadastro do escritório`,
      );
    }
    onNotify('Chave PIX salva no cadastro padrão com sucesso.', true);
  };

  const handleAddPlanTierLine = (encoded: string) => {
    if (!encoded) return;
    const [planId, tierId] = encoded.split('::');
    const plan = (state.pl || []).find((p) => p.id === planId);
    const tier = plan?.precos.find((t) => t.id === tierId);
    if (!plan || !tier) return;
    const desc = `Plano ${plan.nome} (${tier.r})`;
    setItens((prev) => {
      if (prev.length === 1 && !prev[0].descricao.trim() && Number(prev[0].valorUnitario) === 0) {
        return [{ ...prev[0], descricao: desc, quantidade: 1, valorUnitario: tier.valor }];
      }
      return [...prev, { id: uid(), descricao: desc, quantidade: 1, valorUnitario: tier.valor }];
    });
    if (!titulo.trim()) {
      setTitulo(`Proposta comercial — ${desc}`);
    }
  };

  const handleUpdateLine = (id: string, patch: Partial<QuoteLineItem>) => {
    setItens((prev) => prev.map((it) => (it.id === id ? { ...it, ...patch } : it)));
  };

  const handleRemoveLine = (id: string) => {
    setItens((prev) => (prev.length > 1 ? prev.filter((it) => it.id !== id) : prev));
  };

  const deliverQuoteToClientArea = async (
    quote: CommercialQuote,
    targetClient: Client,
    isBrandNewQuote = false,
  ) => {
    if (!onUpdateState) return;
    setBusyId(quote.id);
    try {
      const accountant = resolveDocumentAccountant(state);
      const quoteWithClient: CommercialQuote = {
        ...quote,
        cli: targetClient.id,
        destinatarioNome: quote.destinatarioNome || targetClient.nome,
        destinatarioDoc: quote.destinatarioDoc || targetClient.doc,
        destinatarioTel: quote.destinatarioTel || targetClient.tel,
        destinatarioEmail: quote.destinatarioEmail || targetClient.email,
        destinatarioEnd: quote.destinatarioEnd || targetClient.end,
        status:
          quote.status === 'rascunho' ? 'pendente' : normalizeSelectableQuoteStatus(quote.status),
      };

      const {
        blob: rawBlob,
        filename: rawFilename,
        manualSignaturePlacement,
        backgroundRgb,
      } = await generateCommercialQuotePdf(
        quoteWithClient,
        state.config.prest,
        {
          accountant,
          variant: pdfVariant,
          customAccentHex,
        },
      );
      let blob = rawBlob;
      if (signingSelection.useManualSignature || signingSelection.useDigitalCertificate) {
        const resolvedManual = resolveDocumentManualSignature({
          currentUser: signingUser,
          company: issuerClient,
          provider: state.config.prest,
          isInternalOfficeUser,
          preferredScope: signingSelection.manualSignatureScope,
        }).active;
        const selectedCert =
          hostedCerts.find((c) => c.id === signingSelection.certificateId) ||
          hostedCerts[0] ||
          null;
        const signed = await applyDocumentFinalizationSignatures({
          pdfBlob: rawBlob,
          filename: rawFilename,
          useManualSignature: signingSelection.useManualSignature,
          manualSignature: resolvedManual,
          manualPlacement: manualSignaturePlacement,
          manualBackgroundRgb: backgroundRgb,
          useDigitalCertificate: signingSelection.useDigitalCertificate,
          certificateId: signingSelection.certificateId || selectedCert?.id,
          selectedCertificate: selectedCert,
          signerName:
            resolvedManual?.signerName ||
            issuerClient?.assinaturaManualNome ||
            issuerClient?.nome ||
            state.config.prest.contador ||
            state.config.prest.nome,
          signerDoc: resolvedManual?.signerDoc || issuerClient?.doc || state.config.prest.cpf,
          location: state.config.prest.cidade || 'Brasil',
        });
        blob = signed.blob;
        if (signed.signedManually && resolvedManual) {
          onRecordDocumentSigningAudit?.({
            documentLabel: `Orçamento ${quote.numero}`,
            signatureSource: resolvedManual.source,
            signerName: resolvedManual.signerName,
            companyId: issuerClient?.id || targetClient.id,
            companyName: issuerClient?.nome || targetClient.nome,
          });
        }
      }
      const aid = `quote_${quote.id}_${Date.now()}`;
      const stored = await storeUploadedBlob(aid, blob);
      const docId = quote.docAreaClienteId || `doc_orc_${uid()}`;

      const { updatedQuote, documentItem } = buildClientAreaQuotePayload({
        quote: quoteWithClient,
        targetClient,
        docId,
        aid: stored.aid,
        url: stored.url,
        size: stored.sizeBytes,
        actorName,
        today,
      });

      onUpdateState(
        (prev) => {
          const existingQuotes = prev.quotes || [];
          const hasQuote = existingQuotes.some((q) => q.id === updatedQuote.id);
          const nextQuotes = hasQuote
            ? existingQuotes.map((q) => (q.id === updatedQuote.id ? updatedQuote : q))
            : [updatedQuote, ...existingQuotes];

          const existingDocs = prev.d || [];
          const hasDoc = existingDocs.some((d) => d.id === documentItem.id);
          const nextDocs = hasDoc
            ? existingDocs.map((d) => (d.id === documentItem.id ? documentItem : d))
            : [documentItem, ...existingDocs];

          return {
            ...prev,
            quotes: nextQuotes,
            d: nextDocs,
          };
        },
        `${isBrandNewQuote ? 'Criou e enviou' : 'Enviou'} orçamento ${updatedQuote.numero} (${brl(updatedQuote.total)}) para a Área do Cliente de ${targetClient.nome}`,
      );

      onNotify(
        `Orçamento ${updatedQuote.numero} enviado diretamente para a Área do Cliente de ${targetClient.nome}.`,
        true,
      );
    } catch {
      onNotify('Não foi possível enviar o orçamento para a Área do Cliente.');
    } finally {
      setBusyId(null);
    }
  };

  const handleRequestSendToClientArea = async (quote: CommercialQuote) => {
    const linked = quote.cli ? state.c.find((c) => c.id === quote.cli) : undefined;
    if (linked) {
      await deliverQuoteToClientArea(quote, linked, false);
      return;
    }
    setSendPickerClientId(activeClientId || state.c[0]?.id || '');
    setSendTargetQuote(quote);
  };

  const handleConfirmSendModal = async (e: FormEvent) => {
    e.preventDefault();
    if (!sendTargetQuote) return;
    const targetClient = state.c.find((c) => c.id === sendPickerClientId);
    if (!targetClient) {
      onNotify('Selecione o cliente vinculado para receber o orçamento.');
      return;
    }
    const quoteToSend = sendTargetQuote;
    setSendTargetQuote(null);
    await deliverQuoteToClientArea(quoteToSend, targetClient, false);
  };

  const handleSaveQuote = async (e: FormEvent) => {
    e.preventDefault();
    if (!onUpdateState) return;
    const linkedClient = !issuerClient && selectedClientId
      ? state.c.find((c) => c.id === selectedClientId)
      : undefined;
    const resolvedDestName = destNome.trim() || linkedClient?.nome || '';

    if (!resolvedDestName) {
      onNotify('Informe o nome do destinatário ou vincule um cliente cadastrado.');
      return;
    }

    const cleanTitle = titulo.trim();
    const normalizedLines = itens
      .map((i, idx) => ({
        ...i,
        descricao: i.descricao.trim() || (idx === 0 ? cleanTitle : ''),
        quantidade: Math.max(0.01, Number(i.quantidade) || 0),
        valorUnitario: Math.max(0, Number(i.valorUnitario) || 0),
      }))
      .filter((i) => i.descricao.length > 0);

    if (!normalizedLines.length) {
      onNotify('Informe a descrição do orçamento ou de pelo menos um item.');
      return;
    }

    const totals = calculateQuoteTotals(normalizedLines, Number(desconto) || 0);
    const validDays = Math.max(1, Math.min(365, Math.round(Number(validadeDias) || 15)));
    const emission = dataEmissao || today;
    const validUntil = computeQuoteValidUntil(emission, validDays);
    const year = Number(emission.slice(0, 4)) || new Date().getFullYear();

    const shouldDeliverNow = allowClientAreaDelivery && sendImmediately && Boolean(linkedClient);

    const normDestAddr = normalizeStructuredAddress(destAddr);
    const hasDestAddr = hasStructuredAddressData(normDestAddr);
    const formattedDestEnd = hasDestAddr ? formatStructuredAddress(normDestAddr) : '';
    const resolvedPixTipo = isPixPaymentMethod(formaPagamento) ? pixTipo : undefined;
    const resolvedPixChave = isPixPaymentMethod(formaPagamento)
      ? pixChave.trim() || undefined
      : undefined;

    if (editingQuote) {
      const updated: CommercialQuote = {
        ...editingQuote,
        cli: issuerClient ? undefined : selectedClientId || undefined,
        destinatarioNome: resolvedDestName,
        destinatarioDoc: destDoc.trim() || linkedClient?.doc || undefined,
        destinatarioTel: destTel.trim() || linkedClient?.tel || undefined,
        destinatarioEmail: destEmail.trim() || linkedClient?.email || undefined,
        destinatarioEnd: formattedDestEnd || linkedClient?.end || undefined,
        destinatarioEnderecoDetalhado: hasDestAddr
          ? normDestAddr
          : linkedClient?.enderecoDetalhado,
        titulo: cleanTitle || normalizedLines[0].descricao || 'Orçamento Comercial',
        itens: normalizedLines,
        desconto: totals.desconto,
        subtotal: totals.subtotal,
        total: totals.total,
        validadeDias: validDays,
        dataEmissao: emission,
        dataValidade: validUntil,
        formaPagamento: formaPagamento || undefined,
        pixTipo: resolvedPixTipo,
        pixChave: resolvedPixChave,
        prazoEntrega: prazoEntrega.trim() || undefined,
        condicoesPagamento: condicoesPagamento.trim() || undefined,
        observacoes: observacoes.trim() || undefined,
        status,
      };
      setModalOpen(false);
      if (shouldDeliverNow && linkedClient) {
        await deliverQuoteToClientArea(updated, linkedClient, false);
        return;
      }
      onUpdateState(
        (prev) => ({
          ...prev,
          quotes: (prev.quotes || []).map((q) => (q.id === updated.id ? updated : q)),
        }),
        `Atualizou orçamento ${updated.numero} para ${updated.destinatarioNome}`,
      );
      onNotify(`Orçamento ${updated.numero} atualizado.`, true);
    } else {
      const numero = nextQuoteNumber(state.quotes || [], year);
      const created: CommercialQuote = {
        id: uid(),
        numero,
        cli: issuerClient ? undefined : selectedClientId || undefined,
        issuerClientId: issuerClient?.id,
        destinatarioNome: resolvedDestName,
        destinatarioDoc: destDoc.trim() || linkedClient?.doc || undefined,
        destinatarioTel: destTel.trim() || linkedClient?.tel || undefined,
        destinatarioEmail: destEmail.trim() || linkedClient?.email || undefined,
        destinatarioEnd: formattedDestEnd || linkedClient?.end || undefined,
        destinatarioEnderecoDetalhado: hasDestAddr
          ? normDestAddr
          : linkedClient?.enderecoDetalhado,
        titulo: cleanTitle || normalizedLines[0].descricao || 'Orçamento Comercial',
        itens: normalizedLines,
        desconto: totals.desconto,
        subtotal: totals.subtotal,
        total: totals.total,
        validadeDias: validDays,
        dataEmissao: emission,
        dataValidade: validUntil,
        formaPagamento: formaPagamento || undefined,
        pixTipo: resolvedPixTipo,
        pixChave: resolvedPixChave,
        prazoEntrega: prazoEntrega.trim() || undefined,
        condicoesPagamento: condicoesPagamento.trim() || undefined,
        observacoes: observacoes.trim() || undefined,
        status,
        criadoPor: issuerClient ? issuerClient.nome : actorName,
        criadoEm: Date.now(),
      };
      setModalOpen(false);
      if (shouldDeliverNow && linkedClient) {
        await deliverQuoteToClientArea(created, linkedClient, true);
        return;
      }
      onUpdateState(
        (prev) => ({
          ...prev,
          quotes: [created, ...(prev.quotes || [])],
        }),
        `Criou orçamento ${created.numero} (${brl(created.total)}) para ${created.destinatarioNome}`,
      );
      onNotify(
        created.status === 'rascunho'
          ? `Rascunho de orçamento ${created.numero} salvo com sucesso.`
          : `Orçamento ${created.numero} criado com sucesso.`,
        true,
      );
      if (signingSelection.useManualSignature || signingSelection.useDigitalCertificate) {
        void executeQuotePdfAction(created, 'download', signingSelection);
      }
    }
  };

  const handleDuplicate = (quote: CommercialQuote) => {
    if (!onUpdateState) return;
    const year = Number(today.slice(0, 4)) || new Date().getFullYear();
    const numero = nextQuoteNumber(state.quotes || [], year);
    const copy: CommercialQuote = {
      ...quote,
      id: uid(),
      numero,
      itens: quote.itens.map((i) => ({ ...i, id: uid() })),
      dataEmissao: today,
      dataValidade: computeQuoteValidUntil(today, quote.validadeDias || 15),
      status: 'rascunho',
      enviadoParaAreaCliente: false,
      enviadoParaAreaClienteEm: undefined,
      enviadoParaAreaClientePor: undefined,
      docAreaClienteId: undefined,
      criadoEm: Date.now(),
      modelo: false,
    };
    onUpdateState(
      (prev) => ({
        ...prev,
        quotes: [copy, ...(prev.quotes || [])],
      }),
      `Duplicou orçamento ${quote.numero} como rascunho ${copy.numero}`,
    );
    onNotify(`Orçamento duplicado como rascunho ${copy.numero}.`, true);
  };

  const handleChangeStatus = (quote: CommercialQuote, nextStatus: QuoteStatus) => {
    if (!onUpdateState) return;
    onUpdateState(
      (prev) => ({
        ...prev,
        quotes: (prev.quotes || []).map((q) =>
          q.id === quote.id ? { ...q, status: nextStatus } : q,
        ),
        d: quote.docAreaClienteId
          ? (prev.d || []).map((doc) =>
              doc.id === quote.docAreaClienteId
                ? {
                    ...doc,
                    desc: `Orçamento ${quote.numero} (${QUOTE_STATUS_LABELS[nextStatus]})`,
                  }
                : doc,
            )
          : prev.d,
      }),
      `Alterou status do orçamento ${quote.numero} para ${QUOTE_STATUS_LABELS[nextStatus]}`,
    );
    onNotify(`Status do orçamento ${quote.numero}: ${QUOTE_STATUS_LABELS[nextStatus]}.`, true);
  };

  const handleQuickSaveManualSignature = (imageUrl: string) => {
    if (!onUpdateState) return;
    if (issuerClient) {
      onUpdateState(
        (prev) => ({
          ...prev,
          c: prev.c.map((c) =>
            c.id === issuerClient.id ? { ...c, assinaturaManualUrl: imageUrl } : c,
          ),
        }),
        `Cadastrou assinatura manual para ${issuerClient.nome}`,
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

  const executeQuotePdfAction = async (
    quote: CommercialQuote,
    mode: 'preview' | 'download',
    selection: DocumentSigningSelection,
  ) => {
    setBusyId(quote.id);
    try {
      const accountant = issuerClient ? undefined : resolveDocumentAccountant(state);
      const { blob, filename, manualSignaturePlacement, backgroundRgb } = await generateCommercialQuotePdf(quote, state.config.prest, {
        issuerClient,
        accountant,
        variant: pdfVariant,
        customAccentHex,
      });

      let finalBlob = blob;
      let finalFilename = filename;
      const signSummary: string[] = [];

      if (selection.useManualSignature || selection.useDigitalCertificate) {
        const resolvedManual = resolveDocumentManualSignature({
          currentUser: signingUser,
          company: issuerClient,
          provider: state.config.prest,
          isInternalOfficeUser,
          preferredScope: selection.manualSignatureScope,
        }).active;
        const selectedCert =
          hostedCerts.find((c) => c.id === selection.certificateId) || hostedCerts[0] || null;
        const signed = await applyDocumentFinalizationSignatures({
          pdfBlob: blob,
          filename,
          useManualSignature: selection.useManualSignature,
          manualSignature: resolvedManual,
          manualPlacement: manualSignaturePlacement,
          manualBackgroundRgb: backgroundRgb,
          useDigitalCertificate: selection.useDigitalCertificate,
          certificateId: selection.certificateId || selectedCert?.id,
          selectedCertificate: selectedCert,
          signerName:
            resolvedManual?.signerName ||
            issuerClient?.assinaturaManualNome ||
            issuerClient?.nome ||
            state.config.prest.contador ||
            state.config.prest.nome,
          signerDoc: resolvedManual?.signerDoc || issuerClient?.doc || state.config.prest.cpf,
          location: state.config.prest.cidade || 'Brasil',
        });
        finalBlob = signed.blob;
        finalFilename = signed.filename;
        if (signed.signedManually && resolvedManual) {
          signSummary.push(
            resolvedManual.source === 'user'
              ? `assinatura manual individual (${resolvedManual.signerName})`
              : 'assinatura manual',
          );
          onRecordDocumentSigningAudit?.({
            documentLabel: `Orçamento ${quote.numero}`,
            signatureSource: resolvedManual.source,
            signerName: resolvedManual.signerName,
            companyId: issuerClient?.id,
            companyName: issuerClient?.nome || state.config.prest.nome,
          });
        }
        if (signed.signedDigitally) signSummary.push('certificado digital');
        if (signed.digitalWarning) {
          onNotify(signed.digitalWarning, true);
        }
      }

      if (mode === 'preview' && onPreviewFile) {
        onPreviewFile({ mode: 'preview', name: finalFilename, url: '', blob: finalBlob });
      } else {
        await triggerDownload(finalFilename, finalBlob);
        onNotify(
          signSummary.length
            ? `Orçamento ${quote.numero} finalizado e baixado com ${signSummary.join(' + ')}.`
            : `Orçamento ${quote.numero} baixado em PDF.`,
          true,
        );
      }
    } catch {
      onNotify('Não foi possível gerar o PDF do orçamento.');
    } finally {
      setBusyId(null);
    }
  };

  const handlePdfAction = (quote: CommercialQuote, mode: 'preview' | 'download') => {
    setPendingPdfAction({ quote, mode });
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-base font-extrabold text-[#0B1F40] dark:text-[#F1F3F8]">
            {issuerClient
              ? `Orçamentos comerciais — ${issuerClient.nome}`
              : 'Gestão e Geração de Orçamentos para Clientes'}
          </h3>
          <p className="text-xs text-[#4B5A73] dark:text-[#B3BFD3]">
            {issuerClient
              ? 'Monte propostas detalhadas com itens, descontos, validade e pré-visualização em PDF.'
              : 'Crie rascunhos com descrição, valor, cliente vinculado e status (pendente, aprovado, cancelado) e envie diretamente para a Área do Cliente.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {!readOnly && onUpdateState && (
            <button
              type="button"
              onClick={openCreateModal}
              className="inline-flex items-center gap-1.5 rounded-xl apex-btn-primary px-4 py-2 text-xs font-bold transition cursor-pointer whitespace-nowrap"
            >
              <Plus className="h-3.5 w-3.5" />
              Novo orçamento
            </button>
          )}
        </div>
      </div>

      {/* KPIs */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <KpiCard
          title="Total de orçamentos"
          value={String(stats.totalCount)}
          subtitle={`${stats.openCount} em rascunho ou pendente`}
          accentColor="#0B1F40"
        />
        <KpiCard
          title="Volume pendente"
          value={brl(stats.pipelineTotal)}
          subtitle="Rascunhos e pendentes válidos"
          accentColor="#C9A23A"
        />
        <KpiCard
          title="Aprovados"
          value={brl(stats.approvedTotal)}
          subtitle={`${stats.approvedCount} proposta(s) aprovada(s)`}
          accentColor="#0E7A4F"
        />
        <KpiCard
          title="Taxa de conversão"
          value={`${stats.conversionRate}%`}
          subtitle={`${stats.approvedCount} aprovado(s) / ${stats.approvedCount + stats.rejectedOrExpiredCount} finalizado(s)`}
          accentColor="#4B5A73"
        />
      </div>

      {(() => {
        const activeManualSig = resolveDocumentManualSignature({
          currentUser: signingUser,
          company: issuerClient,
          provider: state.config.prest,
          isInternalOfficeUser,
        }).active;
        const docAccountant = issuerClient ? undefined : resolveDocumentAccountant(state);
        const previewQuote = filteredQuotes[0] || scopedQuotes[0];
        const previewBrand = issuerClient?.nome || state.config.prest.nome;
        const previewDoc = issuerClient?.doc || state.config.prest.cpf;
        const previewAddr =
          issuerClient?.end ||
          (issuerClient?.enderecoDetalhado
            ? formatStructuredAddress(issuerClient.enderecoDetalhado)
            : '') ||
          state.config.prest.endereco;
        const previewPixKey = issuerClient?.pixChave || state.config.prest.pixChave;
        const previewPixType = getPixKeyTypeLabel(
          issuerClient?.pixTipo || state.config.prest.pixTipo || 'cnpj',
        );
        const previewSigner =
          activeManualSig?.signerName ||
          docAccountant?.nome ||
          issuerClient?.nome ||
          state.config.prest.contador ||
          state.config.prest.nome;
        const previewRole = issuerClient
          ? 'Responsável comercial'
          : docAccountant?.crc
            ? `${docAccountant.cargo || 'Contador Responsável'} · ${docAccountant.crc}`
            : docAccountant?.cargo || 'Responsável Técnico';
        return (
          <CommercialDocumentModelStudio
            documentType="orcamento"
            modelId={pdfVariant}
            onChangeModel={setPdfVariant}
            customAccentHex={customAccentHex}
            onChangeCustomAccentHex={setCustomAccentHex}
            brandName={previewBrand}
            brandDoc={previewDoc}
            brandAddress={previewAddr}
            pixKey={previewPixKey}
            pixTypeLabel={previewPixType}
            signerName={previewSigner}
            signerRole={previewRole}
            manualSignatureUrl={activeManualSig?.imageUrl}
            sampleNumber={previewQuote?.numero || 'ORC-2026-0001'}
            sampleClientName={previewQuote?.destinatarioNome || 'EMPRESA MODELO LTDA'}
            sampleDescription={
              previewQuote?.itens[0]?.descricao ||
              previewQuote?.titulo ||
              'Assessoria contábil, fiscal e societária mensal'
            }
            sampleAmount={previewQuote?.total ?? 1500}
            sampleDateIso={previewQuote?.dataEmissao || today}
            sampleValidUntilIso={previewQuote?.dataValidade || computeQuoteValidUntil(today, 15)}
          />
        );
      })()}

      {/* Filters */}
      <div className="rounded-2xl border border-[#D4E2EA] dark:border-[#183345] bg-white/95 dark:bg-[#0C1D2E]/92 p-3.5 flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="h-3.5 w-3.5 text-[#647D92] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            aria-label="Buscar orçamentos"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar por número, cliente ou descrição..."
            className="w-full rounded-xl border border-[#D4E2EA] dark:border-[#1B384A] bg-[#F3F8FA] dark:bg-[#07131E] pl-8 pr-3 py-1.5 text-sm text-[#071B2D] dark:text-[#EDF4F8]"
          />
        </div>

        <select
          aria-label="Filtrar orçamentos por status"
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as '' | QuoteStatus)}
          className="rounded-xl border border-[#D4E2EA] dark:border-[#1B384A] bg-[#F3F8FA] dark:bg-[#07131E] px-3 py-1.5 text-xs font-bold text-[#071B2D] dark:text-[#EDF4F8]"
        >
          <option value="">Todos os status</option>
          {PRIMARY_QUOTE_STATUS_OPTIONS.map((opt) => (
            <option key={opt.id} value={opt.id}>
              {opt.label}
            </option>
          ))}
          <option value="expirado">Expirado</option>
        </select>
      </div>

      {/* Table */}
      <div className="rounded-2xl border border-[#D4E2EA] dark:border-[#183345] bg-white/95 dark:bg-[#0C1D2E]/92 overflow-x-auto shadow-[0_6px_22px_-16px_rgba(7,27,45,0.28)]">
        {filteredQuotes.length ? (
          <table className="w-full text-sm border-collapse">
            <thead>
              <tr className="bg-[#F1F3F9] dark:bg-[#17263F] text-left text-xs font-bold uppercase tracking-wider text-[#4B5A73] dark:text-[#B3BFD3]">
                <th className="px-3 py-2.5 whitespace-nowrap">Número</th>
                <th className="px-3 py-2.5 min-w-[200px]">Cliente / Descrição</th>
                <th className="px-3 py-2.5 whitespace-nowrap">Emissão / Val.</th>
                <th className="px-3 py-2.5 text-right whitespace-nowrap">Valor</th>
                <th className="px-3 py-2.5 whitespace-nowrap">Status</th>
                <th className="px-3 py-2.5 text-right whitespace-nowrap">Ações</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E0E4EC] dark:divide-[#22314D]">
              {filteredQuotes.map((quote) => {
                const effStatus = resolveEffectiveQuoteStatus(quote, today);
                const selectVal = normalizeSelectableQuoteStatus(quote.status);
                const isBusy = busyId === quote.id;
                const linkedClient = quote.cli
                  ? state.c.find((c) => c.id === quote.cli)
                  : undefined;

                return (
                  <tr
                    key={quote.id}
                    className="hover:bg-[#F8FAFD] dark:hover:bg-[#17263F]/60"
                  >
                    <td className="px-3 py-2.5 font-mono-num text-xs font-bold whitespace-nowrap text-[#0B1F40] dark:text-[#F1F3F8]">
                      {quote.numero}
                    </td>
                    <td className="px-3 py-2.5 min-w-[200px]">
                      <div className="font-bold text-[#0B1F40] dark:text-[#F1F3F8]">
                        {linkedClient?.codigo && (
                          <span className="font-mono-num text-[11px] font-bold text-[#4B5A73] dark:text-[#9DB2CE] mr-1.5">
                            {linkedClient.codigo}
                          </span>
                        )}
                        {linkedClient?.nome || quote.destinatarioNome}
                      </div>
                      <div className="text-xs text-[#4B5A73] dark:text-[#B3BFD3]">
                        {quote.titulo} · {quote.itens.length} item(ns)
                        {quote.formaPagamento ? ` · ${quote.formaPagamento}` : ''}
                      </div>
                      {!issuerClient && quote.enviadoParaAreaCliente && (
                        <div className="mt-1 inline-flex items-center gap-1 text-[11px] font-bold text-[#0E7A4F] dark:text-[#4CC38A]">
                          <CheckCircle2 className="h-3 w-3 shrink-0" />
                          <span>
                            Na Área do Cliente
                            {quote.enviadoParaAreaClienteEm
                              ? ` · ${new Date(quote.enviadoParaAreaClienteEm).toLocaleDateString('pt-BR')}`
                              : ''}
                          </span>
                        </div>
                      )}
                    </td>
                    <td className="px-3 py-2.5 font-mono-num text-xs whitespace-nowrap text-[#4B5A73] dark:text-[#B3BFD3]">
                      <div>{formatDate(quote.dataEmissao)}</div>
                      <div className="text-[11px] opacity-80">Vál.: {formatDate(quote.dataValidade)}</div>
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono-num font-bold whitespace-nowrap text-[#0B1F40] dark:text-[#F1F3F8]">
                      <div>{brl(quote.total)}</div>
                      {quote.desconto > 0 && (
                        <div className="text-[11px] font-normal text-[#4B5A73] dark:text-[#B3BFD3]">
                          Desc.: {brl(quote.desconto)}
                        </div>
                      )}
                    </td>
                    <td className="px-3 py-2.5 whitespace-nowrap">
                      <div className="flex flex-col items-start gap-1">
                        <QuoteStatusBadge status={effStatus} />
                        {!readOnly && onUpdateState && (
                          <select
                            aria-label={`Status do orçamento ${quote.numero}`}
                            value={selectVal}
                            onChange={(e) =>
                              handleChangeStatus(quote, e.target.value as QuoteStatus)
                            }
                            className="rounded-md border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-1.5 py-0.5 text-[11px] font-semibold text-[#4B5A73] dark:text-[#B3BFD3]"
                          >
                            {PRIMARY_QUOTE_STATUS_OPTIONS.map((opt) => (
                              <option key={opt.id} value={opt.id}>
                                {opt.label}
                              </option>
                            ))}
                            {effStatus === 'expirado' && <option value="expirado">Expirado</option>}
                          </select>
                        )}
                      </div>
                    </td>
                    <td className="px-3 py-2.5 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        {allowClientAreaDelivery && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleRequestSendToClientArea(quote)}
                            title={
                              quote.enviadoParaAreaCliente
                                ? 'Reenviar PDF atualizado para a Área do Cliente'
                                : 'Enviar orçamento diretamente para a Área do Cliente'
                            }
                            aria-label={
                              quote.enviadoParaAreaCliente
                                ? `Reenviar orçamento ${quote.numero} para a Área do Cliente`
                                : `Enviar orçamento ${quote.numero} para a Área do Cliente`
                            }
                            className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-xs font-bold transition cursor-pointer disabled:opacity-50 ${
                              quote.enviadoParaAreaCliente
                                ? 'border-[#0E7A4F]/35 bg-[#0E7A4F]/10 text-[#0E7A4F] dark:text-[#4CC38A] hover:brightness-95'
                                : 'border-[#8C6A12]/40 dark:border-[#D4A437]/40 bg-[#FDF8EC] dark:bg-[#1D1B14] text-[#8C6A12] dark:text-[#D4A437] hover:brightness-95'
                            }`}
                          >
                            <Send className="h-3 w-3 shrink-0" />
                            <span>
                              {quote.enviadoParaAreaCliente ? 'Reenviar' : 'Enviar ao cliente'}
                            </span>
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handlePdfAction(quote, 'preview')}
                          aria-label={`Visualizar PDF do orçamento ${quote.numero}`}
                          className="inline-flex items-center gap-1 text-xs font-bold text-[#0B1F40] dark:text-[#D4A437] hover:underline cursor-pointer disabled:opacity-50 px-1"
                        >
                          <Eye className="h-3.5 w-3.5" />
                          <span>Ver PDF</span>
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handlePdfAction(quote, 'download')}
                          aria-label={`Baixar PDF do orçamento ${quote.numero}`}
                          className="inline-flex items-center gap-1 text-xs font-bold text-[#0E7A4F] dark:text-[#4CC38A] hover:underline cursor-pointer disabled:opacity-50 px-1"
                        >
                          <Download className="h-3.5 w-3.5" />
                          <span>Baixar</span>
                        </button>
                        {!readOnly && onUpdateState && (
                          <>
                            <button
                              type="button"
                              onClick={() => openEditModal(quote)}
                              title="Editar orçamento"
                              aria-label={`Editar orçamento ${quote.numero}`}
                              className="p-1 text-[#4B5A73] dark:text-[#B3BFD3] hover:text-[#0B1F40] dark:hover:text-white cursor-pointer"
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDuplicate(quote)}
                              title="Duplicar como rascunho"
                              aria-label={`Duplicar orçamento ${quote.numero}`}
                              className="p-1 text-[#4B5A73] dark:text-[#B3BFD3] hover:text-[#0B1F40] dark:hover:text-white cursor-pointer"
                            >
                              <Copy className="h-3.5 w-3.5" />
                            </button>
                            {canDelete && (
                              <button
                                type="button"
                                onClick={() => setDeleteTarget(quote)}
                                title="Excluir orçamento"
                                aria-label={`Excluir orçamento ${quote.numero}`}
                                className="p-1 text-[#B03A2E] dark:text-[#F07B6E] hover:brightness-110 cursor-pointer"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            )}
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        ) : (
          <div className="p-8 text-center space-y-2">
            <FileText className="h-7 w-7 mx-auto text-[#7D8B9F]" />
            <p className="text-sm font-bold text-[#0B1F40] dark:text-[#F1F3F8]">
              Nenhum orçamento cadastrado ainda
            </p>
            <p className="text-xs text-[#4B5A73] dark:text-[#B3BFD3]">
              Crie um rascunho de orçamento com descrição, valor, cliente vinculado e status para gerar PDF ou enviar à Área do Cliente.
            </p>
            {!readOnly && onUpdateState && (
              <button
                type="button"
                onClick={openCreateModal}
                className="mt-2 inline-flex items-center gap-1.5 rounded-xl apex-btn-primary px-4 py-2 text-xs font-bold cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" />
                Criar primeiro orçamento
              </button>
            )}
          </div>
        )}
      </div>

      {/* Create / Edit Modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={
          editingQuote
            ? `Editar orçamento ${editingQuote.numero}`
            : 'Novo rascunho / orçamento comercial'
        }
        maxWidthClass="max-w-3xl"
      >
        <form onSubmit={handleSaveQuote} className="space-y-4">
          {!readOnly && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#D4A437]/30 bg-[#FAFBFD] dark:bg-[#0D1A2E] px-3 py-2">
              <div className="min-w-0">
                <p className="text-xs font-extrabold text-[#0B1F40] dark:text-[#F1F3F8]">
                  Preenchimento inteligente por voz
                </p>
                <p className="text-[11px] text-[#4B5A73] dark:text-[#B3BFD3]">
                  Dite cliente, título da proposta, serviço, valor, validade e forma de pagamento.
                </p>
              </div>
              <VoiceFormButton
                context={voiceContext}
                onApplyValues={handleApplyVoiceValues}
                sessionKey={editingQuote?.id || 'novo-orcamento'}
                compact
                onNotify={onNotify}
                exampleHint="Crie um orçamento de abertura de empresa para Maria Oliveira no valor de mil e oitocentos reais, validade de dez dias, pagamento por PIX."
              />
            </div>
          )}

          {(issuerClient ? companyCustomerChoices.length > 0 : state.c.length > 0) && (
            <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
              {issuerClient
                ? `Selecionar cliente cadastrado de ${issuerClient.nome} (opcional)`
                : 'Selecionar cliente já cadastrado (opcional)'}
              <select
                aria-label="Selecionar cliente já cadastrado"
                data-testid="quote-client-picker"
                value={selectedClientId}
                onChange={(e) => handleSelectExistingClient(e.target.value)}
                className="mt-1 w-full rounded-xl border border-[#D4A437]/50 bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm text-[#0B1F40] dark:text-[#F1F3F8]"
              >
                <option value="">Sem vínculo (prospecto / cliente avulso)</option>
                {issuerClient
                  ? companyCustomerChoices.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.codigo ? `${c.codigo} · ` : ''}
                        {c.nome}
                        {c.documento ? ` · ${c.documento}` : ''}
                      </option>
                    ))
                  : state.c.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.codigo ? `${c.codigo} · ` : ''}
                        {c.nome}
                        {c.doc ? ` · ${c.doc}` : ''}
                      </option>
                    ))}
              </select>
            </label>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
              Nome do destinatário / cliente *
              <input
                type="text"
                required
                data-testid="quote-dest-name"
                value={destNome}
                onChange={(e) => setDestNome(e.target.value)}
                placeholder="Ex.: Comércio Silva Ltda"
                className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal text-[#0B1F40] dark:text-[#F1F3F8]"
              />
            </label>
            <TypedDocumentInput
              label={destDocType === 'cnpj' ? 'CNPJ do destinatário' : 'CPF do destinatário'}
              docType={destDocType}
              onDocTypeChange={(next) => {
                if (next === 'cnpj' || next === 'cpf') setDestDocType(next);
              }}
              allowedTypes={['cnpj', 'cpf']}
              value={destDoc}
              onChange={setDestDoc}
              onLookupRfb={
                destDocType === 'cnpj'
                  ? async () => {
                      setDestRfbLoading(true);
                      try {
                        const res = await lookupCnpjReceitaFederal(destDoc);
                        if (!res.ok) {
                          onNotify(res.message);
                          return;
                        }
                        setDestDoc(res.data.cnpj);
                        if (res.data.razaoSocial) setDestNome(res.data.razaoSocial);
                        if (res.data.telefone) {
                          const pk = detectPhoneKind(res.data.telefone);
                          setDestPhoneKind(pk);
                          setDestTel(formatBrPhone(res.data.telefone, pk));
                        }
                        if (res.data.email) setDestEmail(res.data.email);
                        if (res.data.endereco) setDestAddr(normalizeStructuredAddress(res.data.endereco));
                        onNotify(`Dados carregados da Receita Federal (${res.data.razaoSocial}).`, true);
                      } finally {
                        setDestRfbLoading(false);
                      }
                    }
                  : undefined
              }
              lookupLoading={destRfbLoading}
              lookupLabel="RFB"
            />
            <TypedPhoneInput
              label="Telefone / WhatsApp"
              phoneKind={destPhoneKind}
              onPhoneKindChange={setDestPhoneKind}
              value={destTel}
              onChange={setDestTel}
            />
            <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
              E-mail
              <input
                type="email"
                data-testid="quote-dest-email"
                value={destEmail}
                onChange={(e) => setDestEmail(e.target.value)}
                placeholder="contato@cliente.com.br"
                className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal text-[#0B1F40] dark:text-[#F1F3F8]"
              />
            </label>
          </div>

          <AddressFields
            value={destAddr}
            onChange={setDestAddr}
            compact
            showSummaryPreview
            title="Endereço do destinatário"
          />

          {/* Modelos de orçamento por atividade / nicho */}
          <div
            data-testid="quote-niche-templates"
            className="rounded-xl border border-[#DCE5F2] dark:border-[#22314D] bg-[#FAFBFD] dark:bg-[#0A1424]/70 p-3 space-y-2"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-wider text-[#0B1F40] dark:text-[#F1F3F8]">
                <Sparkles className="h-3.5 w-3.5 text-[#C9A23A]" />
                Modelos de descrição e itens por atividade / nicho
              </span>
              <select
                aria-label="Atividade ou nicho da empresa para orçamento"
                data-testid="quote-niche-select"
                value={selectedNiche}
                onChange={(e) => setSelectedNiche(e.target.value as BusinessNicheId)}
                className="rounded-lg border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#0D1B33] px-2.5 py-1 text-xs font-bold text-[#0B1F40] dark:text-[#F1F3F8]"
              >
                {BUSINESS_NICHES.map((n) => (
                  <option key={n.id} value={n.id}>
                    {n.label}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {quoteTemplates.map((tpl) => (
                <button
                  key={tpl.id}
                  type="button"
                  data-testid={`quote-tpl-${tpl.id}`}
                  onClick={() => handleApplyQuoteTemplate(tpl)}
                  className="rounded-lg border border-[#D4E2EA] dark:border-[#22314D] bg-white dark:bg-[#111F36] hover:border-[#D4A437] hover:bg-[#FDFBF5] dark:hover:bg-[#1A2842] px-2.5 py-1 text-[11px] font-semibold text-[#0B1F40] dark:text-[#DCE6F5] transition cursor-pointer"
                >
                  {tpl.label}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <label className="block sm:col-span-2 text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
              Descrição / Objeto do orçamento *
              <input
                type="text"
                required
                value={titulo}
                onChange={(e) => {
                  const nextVal = e.target.value;
                  setTitulo(nextVal);
                  setItens((prev) => {
                    if (prev.length === 1 && (!prev[0].descricao || prev[0].descricao === titulo)) {
                      return [{ ...prev[0], descricao: nextVal }];
                    }
                    return prev;
                  });
                }}
                placeholder="Ex.: Assessoria contábil e regularização fiscal"
                className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal text-[#0B1F40] dark:text-[#F1F3F8]"
              />
            </label>
            <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
              Status
              <select
                aria-label="Status do orçamento"
                value={status}
                onChange={(e) => setStatus(e.target.value as QuoteStatus)}
                className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-bold text-[#0B1F40] dark:text-[#F1F3F8]"
              >
                {PRIMARY_QUOTE_STATUS_OPTIONS.map((opt) => (
                  <option key={opt.id} value={opt.id}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </label>
          </div>

          {/* Line items */}
          <div className="space-y-2 border-t border-[#E0E4EC] dark:border-[#22314D] pt-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-extrabold uppercase tracking-wider text-[#0B1F40] dark:text-[#F1F3F8]">
                Itens e valores do orçamento
              </span>
              <div className="flex flex-wrap items-center gap-2">
                {!issuerClient && (state.pl || []).some((p) => p.status !== 'arquivado' && p.precos.length > 0) && (
                  <select
                    aria-label="Adicionar plano cadastrado ao orçamento"
                    value=""
                    onChange={(e) => handleAddPlanTierLine(e.target.value)}
                    className="rounded-lg border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-2.5 py-1 text-xs font-semibold text-[#0B1F40] dark:text-[#F1F3F8]"
                  >
                    <option value="">+ Inserir plano do catálogo...</option>
                    {(state.pl || [])
                      .filter((p) => p.status !== 'arquivado')
                      .flatMap((p) =>
                        p.precos.map((t) => (
                          <option key={`${p.id}::${t.id}`} value={`${p.id}::${t.id}`}>
                            {p.nome} · {t.r} ({brl(t.valor)})
                          </option>
                        )),
                      )}
                  </select>
                )}
                <button
                  type="button"
                  onClick={() => setItens((prev) => [...prev, createEmptyLine()])}
                  className="inline-flex items-center gap-1 text-xs font-bold text-[#8C6A12] dark:text-[#D4A437] hover:underline cursor-pointer"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Adicionar item
                </button>
              </div>
            </div>

            <div className="grid grid-cols-12 gap-2 text-[11px] font-bold text-[#4B5A73] dark:text-[#B3BFD3] px-0.5">
              <span className="col-span-12 sm:col-span-6">Descrição do serviço/item</span>
              <span className="col-span-4 sm:col-span-2">Qtd</span>
              <span className="col-span-5 sm:col-span-2">Valor (R$)</span>
              <span className="col-span-3 sm:col-span-2 text-right">Subtotal</span>
            </div>

            <div className="space-y-2">
              {itens.map((line, index) => (
                <div
                  key={line.id}
                  className="grid grid-cols-12 gap-2 items-center"
                >
                  <input
                    type="text"
                    required
                    aria-label={`Descrição do item ${index + 1}`}
                    value={line.descricao}
                    onChange={(e) => handleUpdateLine(line.id, { descricao: e.target.value })}
                    placeholder={`Descrição do item ${index + 1}`}
                    className="col-span-12 sm:col-span-6 rounded-lg border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-1.5 text-sm text-[#0B1F40] dark:text-[#F1F3F8]"
                  />
                  <input
                    type="number"
                    min="0.01"
                    step="0.01"
                    aria-label={`Quantidade do item ${index + 1}`}
                    value={line.quantidade}
                    onChange={(e) =>
                      handleUpdateLine(line.id, { quantidade: Number(e.target.value) || 0 })
                    }
                    className="col-span-4 sm:col-span-2 rounded-lg border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-2.5 py-1.5 text-sm font-mono-num text-[#0B1F40] dark:text-[#F1F3F8]"
                  />
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    aria-label={`Valor unitário do item ${index + 1}`}
                    value={line.valorUnitario}
                    onChange={(e) =>
                      handleUpdateLine(line.id, { valorUnitario: Number(e.target.value) || 0 })
                    }
                    className="col-span-5 sm:col-span-2 rounded-lg border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-2.5 py-1.5 text-sm font-mono-num text-[#0B1F40] dark:text-[#F1F3F8]"
                  />
                  <div className="col-span-3 sm:col-span-2 flex items-center justify-end gap-1.5">
                    <span className="text-xs font-mono-num font-bold text-[#0B1F40] dark:text-[#F1F3F8]">
                      {brl((Number(line.quantidade) || 0) * (Number(line.valorUnitario) || 0))}
                    </span>
                    {itens.length > 1 && (
                      <button
                        type="button"
                        onClick={() => handleRemoveLine(line.id)}
                        aria-label={`Remover item ${index + 1}`}
                        className="p-1 text-[#B03A2E] dark:text-[#F07B6E] cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Discount, validity, dates, live summary */}
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 pt-2 border-t border-[#E0E4EC] dark:border-[#22314D]">
            <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
              Desconto (R$)
              <input
                type="number"
                min="0"
                step="0.01"
                value={desconto}
                onChange={(e) => setDesconto(e.target.value)}
                className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-1.5 text-sm font-mono-num text-[#0B1F40] dark:text-[#F1F3F8]"
              />
            </label>
            <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
              Data de emissão
              <input
                type="date"
                value={dataEmissao}
                onChange={(e) => setDataEmissao(e.target.value)}
                className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-1.5 text-sm font-mono-num text-[#0B1F40] dark:text-[#F1F3F8]"
              />
            </label>
            <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
              Validade (dias)
              <input
                type="number"
                min="1"
                max="365"
                value={validadeDias}
                onChange={(e) => setValidadeDias(e.target.value)}
                className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-1.5 text-sm font-mono-num text-[#0B1F40] dark:text-[#F1F3F8]"
              />
            </label>
            <div className="rounded-xl bg-[#F8FAFD] dark:bg-[#0D192D] border border-[#E0E4EC] dark:border-[#22314D] px-3 py-2 flex flex-col justify-center">
              <span className="text-[11px] font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
                Valor total
              </span>
              <span className="text-base font-extrabold font-mono-num text-[#0E7A4F] dark:text-[#4CC38A]">
                {brl(draftTotals.total)}
              </span>
            </div>
          </div>

          <div className="space-y-3">
            <PaymentMethodField
              label="Forma de pagamento principal"
              method={formaPagamento}
              onMethodChange={setFormaPagamento}
              pixType={pixTipo}
              onPixTypeChange={setPixTipo}
              pixKey={pixChave}
              onPixKeyChange={setPixChave}
              provider={state.config.prest}
              issuerClient={issuerClient}
              testIdPrefix="quote-payment"
              onSavePixToRegistry={onUpdateState ? handleSavePixToRegistry : undefined}
            />
            <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
              Prazo de entrega / execução
              <input
                type="text"
                data-testid="quote-delivery-term"
                value={prazoEntrega}
                onChange={(e) => setPrazoEntrega(e.target.value)}
                placeholder="Ex.: Início imediato / 5 dias úteis após aprovação"
                className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal text-[#0B1F40] dark:text-[#F1F3F8]"
              />
            </label>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
              Condições comerciais e pagamento
              <textarea
                rows={2}
                value={condicoesPagamento}
                onChange={(e) => setCondicoesPagamento(e.target.value)}
                className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal text-[#0B1F40] dark:text-[#F1F3F8]"
              />
            </label>
            <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
              Observações adicionais
              <textarea
                rows={2}
                value={observacoes}
                onChange={(e) => setObservacoes(e.target.value)}
                className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal text-[#0B1F40] dark:text-[#F1F3F8]"
              />
            </label>
          </div>

          {allowClientAreaDelivery && (
            <div className="rounded-xl border border-[#8C6A12]/35 dark:border-[#D4A437]/35 bg-[#FDF8EC] dark:bg-[#1D1B14] px-3.5 py-2.5">
              <label className="flex items-start gap-2.5 text-xs cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={sendImmediately}
                  disabled={!selectedClientId}
                  onChange={(e) => setSendImmediately(e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded accent-[#0B1F40] dark:accent-[#D4A437] cursor-pointer disabled:opacity-40"
                />
                <span>
                  <strong className="text-[#0B1F40] dark:text-[#F1F3F8]">
                    Enviar diretamente para a Área do Cliente ao salvar
                  </strong>
                  <span className="block text-[11px] text-[#4B5A73] dark:text-[#B3BFD3] mt-0.5">
                    {selectedClientId
                      ? 'O orçamento será publicado em PDF na Área e no Portal do cliente vinculado (rascunhos passam automaticamente para Pendente).'
                      : 'Selecione um cliente vinculado acima para habilitar o envio imediato para a Área do Cliente.'}
                  </span>
                </span>
              </label>
            </div>
          )}

          <DocumentSigningOptionsPanel
            company={issuerClient}
            provider={state.config.prest}
            value={signingSelection}
            onChange={setSigningSelection}
            onQuickSaveManualSignature={onUpdateState ? handleQuickSaveManualSignature : undefined}
            onCertificatesLoaded={setHostedCerts}
            title="Assinatura ao finalizar o orçamento"
            compact
            testIdPrefix="quote-signing"
            onNotify={onNotify}
          />

          <div className="flex justify-end gap-2 pt-2 border-t border-[#E0E4EC] dark:border-[#22314D]">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] px-4 py-2 text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3] cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              className="rounded-xl bg-[#0B1F40] dark:bg-[#D4A437] text-white dark:text-[#1A1305] px-5 py-2 text-xs font-bold hover:brightness-110 cursor-pointer"
            >
              {sendImmediately && selectedClientId
                ? 'Salvar e enviar para Área do Cliente'
                : editingQuote
                  ? 'Salvar alterações'
                  : signingSelection.useManualSignature || signingSelection.useDigitalCertificate
                    ? 'Finalizar e assinar orçamento'
                    : status === 'rascunho'
                      ? 'Salvar rascunho'
                      : 'Salvar orçamento'}
            </button>
          </div>
        </form>
      </Modal>

      <DocumentFinalizeSignModal
        open={Boolean(pendingPdfAction)}
        onClose={() => setPendingPdfAction(null)}
        documentTitle={pendingPdfAction ? `Orçamento ${pendingPdfAction.quote.numero}` : 'Orçamento'}
        documentSubtitle={
          pendingPdfAction
            ? `Destinatário: ${pendingPdfAction.quote.destinatarioNome} · Total: ${brl(pendingPdfAction.quote.total)}. Marque as opções de assinatura desejadas antes de gerar o PDF.`
            : undefined
        }
        actionLabel={
          pendingPdfAction?.mode === 'preview'
            ? 'Finalizar e Visualizar PDF'
            : 'Finalizar e Baixar PDF'
        }
        busy={Boolean(pendingPdfAction && busyId === pendingPdfAction.quote.id)}
        company={issuerClient}
        provider={state.config.prest}
        selection={signingSelection}
        onSelectionChange={setSigningSelection}
        onQuickSaveManualSignature={onUpdateState ? handleQuickSaveManualSignature : undefined}
        onCertificatesLoaded={setHostedCerts}
        onNotify={onNotify}
        onConfirm={() => {
          if (!pendingPdfAction) return;
          const target = pendingPdfAction;
          setPendingPdfAction(null);
          void executeQuotePdfAction(target.quote, target.mode, signingSelection);
        }}
      />

      {/* Pick Client Modal when sending an unlinked quote */}
      <Modal
        open={Boolean(sendTargetQuote)}
        onClose={() => setSendTargetQuote(null)}
        title="Enviar orçamento para a Área do Cliente"
        maxWidthClass="max-w-md"
      >
        <form onSubmit={handleConfirmSendModal} className="space-y-4">
          <p className="text-xs text-[#4B5A73] dark:text-[#B3BFD3] leading-relaxed">
            Este orçamento ainda não está vinculado a uma empresa cadastrada. Escolha o cliente abaixo para vincular e publicar o PDF diretamente na Área e no Portal do Cliente.
          </p>
          <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
            Selecione o cliente de destino *
            <select
              required
              value={sendPickerClientId}
              onChange={(e) => setSendPickerClientId(e.target.value)}
              className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm text-[#0B1F40] dark:text-[#F1F3F8]"
            >
              <option value="">Escolha uma empresa...</option>
              {state.c.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.codigo ? `${c.codigo} · ` : ''}
                  {c.nome}
                  {c.doc ? ` · ${c.doc}` : ''}
                </option>
              ))}
            </select>
          </label>
          <div className="flex justify-end gap-2 pt-2 border-t border-[#E0E4EC] dark:border-[#22314D]">
            <button
              type="button"
              onClick={() => setSendTargetQuote(null)}
              className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] px-4 py-2 text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3] cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#0B1F40] dark:bg-[#D4A437] text-white dark:text-[#1A1305] px-4 py-2 text-xs font-bold hover:brightness-110 cursor-pointer"
            >
              <Send className="h-3.5 w-3.5" />
              Confirmar envio
            </button>
          </div>
        </form>
      </Modal>

      <ConfirmDeleteModal
        open={Boolean(deleteTarget)}
        description={
          deleteTarget
            ? `Excluir o orçamento ${deleteTarget.numero} (${deleteTarget.destinatarioNome})?`
            : undefined
        }
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => {
          if (deleteTarget && onUpdateState) {
            onUpdateState(
              (prev) => ({
                ...prev,
                quotes: (prev.quotes || []).filter((q) => q.id !== deleteTarget.id),
                d: deleteTarget.docAreaClienteId
                  ? (prev.d || []).filter((doc) => doc.id !== deleteTarget.docAreaClienteId)
                  : prev.d,
              }),
              `Excluiu orçamento ${deleteTarget.numero} (${deleteTarget.destinatarioNome})`,
            );
            onNotify(`Orçamento ${deleteTarget.numero} excluído.`, true);
          }
          setDeleteTarget(null);
        }}
      />
    </div>
  );
}
