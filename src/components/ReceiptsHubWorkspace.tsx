import { FormEvent, useEffect, useMemo, useState } from 'react';
import { Download, Eye, Pencil, Plus, ReceiptText, Search, Sparkles, Trash2 } from 'lucide-react';
import {
  AppState,
  Client,
  ClientIssuedReceipt,
  HostedA1CertificateMeta,
  LedgerEntry,
  PixKeyType,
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
  getReceiptDescriptionTemplates,
  isPixPaymentMethod,
  normalizePixKeyType,
  resolveDefaultOfficePixSelection,
  resolvePixKeyForType,
} from '../utils/documentTemplates';
import {
  getClientName,
  getEntryRealizedEntries,
  PAYMENT_METHODS,
  sumValues,
} from '../utils/finance';
import { brl, formatDate, todayIso, uid } from '../utils/format';
import {
  GeneratedReceiptPdfResult,
  generateReceiptPdf,
} from '../utils/pdfReceipt';
import { generateClientIssuedReceiptPdf } from '../utils/quotePdf';
import { getPixKeyTypeLabel } from '../utils/documentTemplates';
import {
  CommercialDocumentModelId,
  loadSavedCommercialAccentColor,
  loadSavedCommercialDocumentModel,
  normalizeCommercialDocumentModelId,
  normalizeCustomAccentHex,
  saveCommercialAccentColor,
  saveCommercialDocumentModel,
} from '../utils/receiptModels';
import { CommercialDocumentModelStudio } from './ReceiptModelPreviewCard';
import { nextClientReceiptNumber } from '../utils/quotes';
import { applyReceiptEditToState } from '../utils/receiptEdit';
import {
  detectDocumentKind,
  detectPhoneKind,
  formatBrPhone,
  formatCpfOrCnpj,
} from '../utils/brDocuments';
import { lookupCnpjReceitaFederal } from '../utils/receitaFederal';
import { resolveCompanyCustomersForCompany } from '../utils/companyCustomers';
import { triggerDownload } from '../utils/storage';
import { AddressFields } from './AddressFields';
import {
  applyDocumentFinalizationSignatures,
  DocumentSigningSelection,
} from '../utils/documentSignaturePipeline';
import { useSigningUser } from '../contexts/SigningUserContext';
import { resolveDocumentManualSignature } from '../utils/userManualSignature';
import {
  DocumentFinalizeSignModal,
  DocumentSigningOptionsPanel,
} from './DocumentSigningOptionsPanel';
import { PreviewTarget } from './FilePreviewModal';
import { TypedDocumentInput, TypedPhoneInput } from './MaskedInputs';
import { ConfirmDeleteModal, Modal } from './Modal';
import { PaymentMethodField } from './PaymentMethodField';
import { KpiCard } from './StatusBadge';
import { VoiceFormButton } from './VoiceFormButton';
import type { VoiceAppliedResult, VoiceFormContext } from '../types/voiceForm';
import { buildClientEntityRecords } from '../utils/voiceFormEngine';

interface ReceiptsHubWorkspaceProps {
  state: AppState;
  activeClientId?: string;
  /** When provided, operates in Client Self-Issuer mode (recibos emitidos pela própria empresa cliente). */
  issuerClient?: Client;
  canDelete?: boolean;
  readOnly?: boolean;
  onUpdateState?: (updater: (prev: AppState) => AppState, auditAction?: string) => void;
  onPreviewFile?: (target: PreviewTarget) => void;
  onNotify: (msg: string, isOk?: boolean) => void;
}

interface UnifiedReceiptRow {
  id: string;
  numero: string;
  pagador: string;
  descricao: string;
  data: string;
  forma: string;
  valor: number;
  source: 'office' | 'client';
  baixaId?: string;
  entry?: LedgerEntry;
  clientReceipt?: ClientIssuedReceipt;
  observacoes?: string;
}

export function ReceiptsHubWorkspace({
  state,
  activeClientId,
  issuerClient,
  canDelete = true,
  readOnly = false,
  onUpdateState,
  onPreviewFile,
  onNotify,
}: ReceiptsHubWorkspaceProps) {
  const today = todayIso();
  const {
    currentUser: signingUser,
    isInternalOfficeUser,
    onRecordDocumentSigningAudit,
  } = useSigningUser();
  const [search, setSearch] = useState('');
  const [modelId, setModelId] = useState<CommercialDocumentModelId>(() =>
    state.config.prest.receiptModel
      ? normalizeCommercialDocumentModelId(state.config.prest.receiptModel)
      : loadSavedCommercialDocumentModel('padrao'),
  );
  const [customAccentHex, setCustomAccentHex] = useState<string | undefined>(() =>
    normalizeCustomAccentHex(state.config.prest.receiptAccentColor) ??
    loadSavedCommercialAccentColor(),
  );
  useEffect(() => {
    saveCommercialDocumentModel(modelId);
  }, [modelId]);
  useEffect(() => {
    saveCommercialAccentColor(customAccentHex);
  }, [customAccentHex]);
  useEffect(() => {
    if (state.config.prest.receiptModel) {
      setModelId(normalizeCommercialDocumentModelId(state.config.prest.receiptModel));
    }
  }, [state.config.prest.receiptModel]);
  useEffect(() => {
    setCustomAccentHex(
      normalizeCustomAccentHex(state.config.prest.receiptAccentColor) ??
        loadSavedCommercialAccentColor(),
    );
  }, [state.config.prest.receiptAccentColor]);
  const [modalOpen, setModalOpen] = useState(false);
  const [editingRow, setEditingRow] = useState<UnifiedReceiptRow | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<ClientIssuedReceipt | null>(null);
  const [hostedCerts, setHostedCerts] = useState<HostedA1CertificateMeta[]>([]);
  const [signingSelection, setSigningSelection] = useState<DocumentSigningSelection>({
    useManualSignature: false,
    useDigitalCertificate: false,
    certificateId: '',
  });
  const [pendingPdfAction, setPendingPdfAction] = useState<{
    row: UnifiedReceiptRow;
    mode: 'preview' | 'download';
  } | null>(null);

  // Modal form fields
  const [selectedClientId, setSelectedClientId] = useState('');
  const [pagadorNome, setPagadorNome] = useState('');
  const [pagadorDocType, setPagadorDocType] = useState<'cnpj' | 'cpf'>('cpf');
  const [pagadorDoc, setPagadorDoc] = useState('');
  const [pagadorRfbLoading, setPagadorRfbLoading] = useState(false);
  const [pagadorPhoneKind, setPagadorPhoneKind] = useState<'celular' | 'fixo'>('celular');
  const [pagadorTel, setPagadorTel] = useState('');
  const [pagadorEmail, setPagadorEmail] = useState('');
  const [pagadorAddr, setPagadorAddr] = useState<StructuredAddress>(createEmptyAddress);
  const [documentoRef, setDocumentoRef] = useState('');
  const [competencia, setCompetencia] = useState(today.slice(0, 7));
  const [selectedNiche, setSelectedNiche] = useState<BusinessNicheId>('contabilidade');
  const [descricao, setDescricao] = useState('');
  const [valor, setValor] = useState('');
  const [data, setData] = useState(today);
  const [forma, setForma] = useState(PAYMENT_METHODS[0] || 'Pix');
  const [pixTipo, setPixTipo] = useState<PixKeyType>(() =>
    normalizePixKeyType((issuerClient || state.config.prest).pixTipo || 'cnpj'),
  );
  const [pixChave, setPixChave] = useState('');
  const [observacoes, setObservacoes] = useState('');

  const rows = useMemo<UnifiedReceiptRow[]>(() => {
    if (issuerClient) {
      return (state.clientIssuedReceipts || [])
        .filter((r) => r.cli === issuerClient.id)
        .sort((a, b) => b.criadoEm - a.criadoEm)
        .map((r) => ({
          id: r.id,
          numero: r.numero,
          pagador: r.pagadorNome,
          descricao: r.descricao,
          data: r.data,
          forma: r.forma,
          valor: r.valor,
          source: 'client',
          clientReceipt: r,
          observacoes: r.observacoes,
        }));
    }

    const list: UnifiedReceiptRow[] = [];
    for (const entry of state.l || []) {
      if (entry.tipo !== 'r') continue;
      if (activeClientId && entry.cli !== activeClientId) continue;
      const realized = getEntryRealizedEntries(entry);
      if (!realized.length && !entry.rnum) continue;

      const payerName = entry.cli
        ? getClientName(state.c, entry.cli)
        : entry.avulsoPagador?.nome || 'Pagador avulso';

      if (realized.length) {
        realized.forEach((b, idx) => {
          list.push({
            id: `${entry.id}-${b.id || idx}`,
            numero: b.rnum || entry.rnum || 'S/N',
            pagador: payerName,
            descricao: entry.desc,
            data: b.data || entry.pago || entry.venc,
            forma: b.forma || entry.forma || 'Pix',
            valor: b.valor,
            source: 'office',
            baixaId: b.id,
            entry,
            observacoes: b.robs || entry.robs,
          });
        });
      }
    }
    return list.sort((a, b) => b.data.localeCompare(a.data));
  }, [state.l, state.c, state.clientIssuedReceipts, activeClientId, issuerClient]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter((r) =>
      `${r.numero} ${r.pagador} ${r.descricao} ${r.forma}`.toLowerCase().includes(q),
    );
  }, [rows, search]);

  const totalIssued = useMemo(() => sumValues(filtered), [filtered]);

  const selectedClientForTemplates = useMemo(
    () =>
      issuerClient ||
      (selectedClientId ? state.c.find((c) => c.id === selectedClientId) : undefined) ||
      (activeClientId ? state.c.find((c) => c.id === activeClientId) : undefined),
    [issuerClient, selectedClientId, activeClientId, state.c],
  );

  const receiptDescTemplates = useMemo(
    () =>
      getReceiptDescriptionTemplates(selectedNiche, {
        companyName: selectedClientForTemplates?.nome,
        competencia,
      }),
    [selectedNiche, selectedClientForTemplates?.nome, competencia],
  );

  const openModal = () => {
    setEditingRow(null);
    const preClient =
      !issuerClient && activeClientId
        ? state.c.find((c) => c.id === activeClientId)
        : undefined;
    const detectedNiche = detectCompanyNiche(
      issuerClient || preClient,
      issuerClient ? 'servicos_gerais' : 'contabilidade',
    );
    setSelectedNiche(detectedNiche);
    setSelectedClientId(preClient?.id || '');
    setPagadorNome(preClient?.nome || '');
    setPagadorDocType(detectDocumentKind(preClient?.doc, 'cpf'));
    setPagadorDoc(preClient?.doc ? formatCpfOrCnpj(preClient.doc) : '');
    const pk = detectPhoneKind(preClient?.tel);
    setPagadorPhoneKind(pk);
    setPagadorTel(preClient?.tel ? formatBrPhone(preClient.tel, pk) : '');
    setPagadorEmail(preClient?.email || '');
    setPagadorAddr(resolveAddressForEdit(preClient?.enderecoDetalhado, preClient?.end));
    setDocumentoRef('');
    setCompetencia(today.slice(0, 7));
    const defaultTpls = getReceiptDescriptionTemplates(detectedNiche, {
      companyName: (issuerClient || preClient)?.nome,
      competencia: today.slice(0, 7),
    });
    setDescricao(
      defaultTpls[0]?.text ||
        (issuerClient
          ? `Prestação de serviços / venda — ${issuerClient.nome}`
          : 'Serviços contábeis e assessoria empresarial'),
    );
    setValor('');
    setData(today);
    setForma('Pix');
    const pixSource = issuerClient || state.config.prest;
    const defaultPix = resolveDefaultOfficePixSelection(pixSource);
    setPixTipo(defaultPix.type);
    setPixChave(defaultPix.value);
    setObservacoes('');
    setModalOpen(true);
  };

  const openEditModal = (row: UnifiedReceiptRow) => {
    setEditingRow(row);
    const pixSource = issuerClient || state.config.prest;
    if (row.source === 'client' && row.clientReceipt) {
      setSelectedClientId('');
      setSelectedNiche(detectCompanyNiche(issuerClient, 'servicos_gerais'));
      setPagadorNome(row.clientReceipt.pagadorNome);
      setPagadorDocType(detectDocumentKind(row.clientReceipt.pagadorDoc, 'cpf'));
      setPagadorDoc(row.clientReceipt.pagadorDoc ? formatCpfOrCnpj(row.clientReceipt.pagadorDoc) : '');
      const pk = detectPhoneKind(row.clientReceipt.pagadorTel);
      setPagadorPhoneKind(pk);
      setPagadorTel(row.clientReceipt.pagadorTel ? formatBrPhone(row.clientReceipt.pagadorTel, pk) : '');
      setPagadorEmail(row.clientReceipt.pagadorEmail || '');
      setPagadorAddr(
        resolveAddressForEdit(
          row.clientReceipt.pagadorEnderecoDetalhado,
          row.clientReceipt.pagadorEnd,
        ),
      );
      setDocumentoRef(row.clientReceipt.documentoRef || '');
      setCompetencia(row.clientReceipt.competencia || (row.clientReceipt.data || today).slice(0, 7));
      setDescricao(row.clientReceipt.descricao);
      setValor(String(row.clientReceipt.valor));
      setData(row.clientReceipt.data || today);
      setForma(row.clientReceipt.forma || PAYMENT_METHODS[0] || 'Pix');
      const pt = normalizePixKeyType(row.clientReceipt.pixTipo || pixSource.pixTipo || 'cnpj');
      setPixTipo(pt);
      setPixChave(row.clientReceipt.pixChave ?? resolvePixKeyForType(pt, pixSource).value);
      setObservacoes(row.clientReceipt.observacoes || '');
    } else if (row.entry) {
      const linked = row.entry.cli ? state.c.find((c) => c.id === row.entry?.cli) : undefined;
      setSelectedNiche(detectCompanyNiche(linked, 'contabilidade'));
      const rawDoc = linked?.doc || row.entry.avulsoPagador?.doc || '';
      const rawTel = linked?.tel || row.entry.avulsoPagador?.tel || '';
      const pk = detectPhoneKind(rawTel);
      setSelectedClientId(linked?.id || '');
      setPagadorNome(linked?.nome || row.entry.avulsoPagador?.nome || row.pagador);
      setPagadorDocType(detectDocumentKind(rawDoc, 'cpf'));
      setPagadorDoc(rawDoc ? formatCpfOrCnpj(rawDoc) : '');
      setPagadorPhoneKind(pk);
      setPagadorTel(rawTel ? formatBrPhone(rawTel, pk) : '');
      setPagadorEmail(linked?.email || row.entry.avulsoPagador?.email || '');
      setPagadorAddr(
        resolveAddressForEdit(
          linked?.enderecoDetalhado || row.entry.avulsoPagador?.enderecoDetalhado,
          linked?.end || row.entry.avulsoPagador?.end,
        ),
      );
      setDocumentoRef(row.entry.documentoRef || '');
      setCompetencia(row.entry.competencia || (row.data || today).slice(0, 7));
      setDescricao(row.descricao);
      setValor(String(row.valor));
      setData(row.data || today);
      setForma(row.forma || PAYMENT_METHODS[0] || 'Pix');
      const pt = normalizePixKeyType(row.entry.pixTipo || pixSource.pixTipo || 'cnpj');
      setPixTipo(pt);
      setPixChave(row.entry.pixChave ?? resolvePixKeyForType(pt, pixSource).value);
      setObservacoes(row.observacoes || '');
    }
    setModalOpen(true);
  };

  const handleSelectClient = (cid: string) => {
    setSelectedClientId(cid);
    if (issuerClient) {
      const cust = companyCustomerChoices.find((c) => c.id === cid);
      if (cust) {
        setPagadorNome(cust.nome);
        setPagadorDocType(detectDocumentKind(cust.documento, cust.tipoPessoa === 'pf' ? 'cpf' : 'cnpj'));
        setPagadorDoc(cust.documento ? formatCpfOrCnpj(cust.documento) : '');
        const rawPhone = cust.whatsapp || cust.telefone || '';
        const pk = detectPhoneKind(rawPhone);
        setPagadorPhoneKind(pk);
        setPagadorTel(rawPhone ? formatBrPhone(rawPhone, pk) : '');
        setPagadorEmail(cust.email || '');
        setPagadorAddr(resolveAddressForEdit(cust.enderecoDetalhado, cust.endereco));
      }
      return;
    }
    const found = state.c.find((c) => c.id === cid);
    if (found) {
      setPagadorNome(found.nome);
      setPagadorDocType(detectDocumentKind(found.doc, 'cnpj'));
      setPagadorDoc(found.doc ? formatCpfOrCnpj(found.doc) : '');
      const pk = detectPhoneKind(found.tel);
      setPagadorPhoneKind(pk);
      setPagadorTel(found.tel ? formatBrPhone(found.tel, pk) : '');
      setPagadorEmail(found.email || '');
      setPagadorAddr(resolveAddressForEdit(found.enderecoDetalhado, found.end));
      setSelectedNiche(detectCompanyNiche(found, 'contabilidade'));
    }
  };

  const companyCustomerChoices = useMemo(
    () => (issuerClient ? resolveCompanyCustomersForCompany(state, issuerClient.id) : []),
    [issuerClient, state],
  );

  const voiceContext = useMemo<VoiceFormContext>(
    () => ({
      moduleId: 'recibo',
      moduleTitle: 'Recibos',
      operationLabel: editingRow ? `Edição de recibo ${editingRow.numero}` : 'Emissão de recibo',
      purpose: 'Preencher os dados de um recibo de pagamento com pagador, CPF/CNPJ, valor, descrição, data e forma de pagamento.',
      todayIso: today,
      fields: [
        {
          key: 'selectedClientId',
          label: 'Cliente / Pagador cadastrado',
          type: 'entity_ref',
          entityGroup: 'clients',
          description: 'Vincule ao cliente já cadastrado quando o nome ou CPF/CNPJ corresponder.',
        },
        {
          key: 'pagadorNome',
          label: 'Recebemos de (Pagador)',
          type: 'text',
          required: true,
          description: 'Nome completo ou Razão Social de quem efetuou o pagamento.',
        },
        {
          key: 'pagadorDoc',
          label: 'CPF ou CNPJ do pagador',
          type: 'cpf_cnpj',
        },
        {
          key: 'pagadorTel',
          label: 'Telefone / WhatsApp do pagador',
          type: 'phone',
        },
        {
          key: 'pagadorEmail',
          label: 'E-mail do pagador',
          type: 'email',
        },
        {
          key: 'descricao',
          label: 'Referente a (Descrição do serviço ou pagamento)',
          type: 'textarea',
          required: true,
        },
        {
          key: 'valor',
          label: 'Valor do recibo (R$)',
          type: 'currency',
          required: true,
        },
        {
          key: 'data',
          label: 'Data do recebimento',
          type: 'date',
          required: true,
        },
        {
          key: 'forma',
          label: 'Forma de pagamento',
          type: 'select',
          required: true,
          options: PAYMENT_METHODS.map((m) => ({ value: m, label: m })),
        },
        {
          key: 'competencia',
          label: 'Competência (AAAA-MM)',
          type: 'month',
        },
        {
          key: 'documentoRef',
          label: 'Documento de referência (NF / Fatura / Contrato)',
          type: 'text',
        },
        {
          key: 'observacoes',
          label: 'Observações',
          type: 'textarea',
        },
      ],
      currentValues: {
        selectedClientId,
        pagadorNome,
        pagadorDoc,
        pagadorTel,
        pagadorEmail,
        descricao,
        valor,
        data,
        forma,
        competencia,
        documentoRef,
        observacoes,
      },
      entities: {
        clients: buildClientEntityRecords(state.c),
      },
      rules: [
        'Se o pagador mencionado corresponder a um cliente em entities.clients, preencha selectedClientId com o id desse cliente.',
        'Caso seja um pagador avulso não cadastrado, omita selectedClientId e preencha pagadorNome e demais dados informados.',
      ],
    }),
    [
      editingRow,
      today,
      selectedClientId,
      pagadorNome,
      pagadorDoc,
      pagadorTel,
      pagadorEmail,
      descricao,
      valor,
      data,
      forma,
      competencia,
      documentoRef,
      observacoes,
      state.c,
    ],
  );

  const handleApplyVoiceValues = (result: VoiceAppliedResult) => {
    const v = result.nextValues;
    const applied = new Set(result.appliedKeys);

    if (applied.has('selectedClientId')) {
      const cid = String(v.selectedClientId || '');
      if (cid) handleSelectClient(cid);
      else setSelectedClientId('');
    }
    if (applied.has('pagadorNome')) setPagadorNome(String(v.pagadorNome || ''));
    if (applied.has('pagadorDoc')) {
      const doc = String(v.pagadorDoc || '');
      if (doc) {
        setPagadorDocType(detectDocumentKind(doc, 'cpf'));
        setPagadorDoc(formatCpfOrCnpj(doc));
      } else {
        setPagadorDoc('');
      }
    }
    if (applied.has('pagadorTel')) {
      const tel = String(v.pagadorTel || '');
      if (tel) {
        const pk = detectPhoneKind(tel);
        setPagadorPhoneKind(pk);
        setPagadorTel(formatBrPhone(tel, pk));
      } else {
        setPagadorTel('');
      }
    }
    if (applied.has('pagadorEmail')) setPagadorEmail(String(v.pagadorEmail || ''));
    if (applied.has('descricao')) setDescricao(String(v.descricao || ''));
    if (applied.has('valor')) setValor(String(v.valor ?? ''));
    if (applied.has('data')) setData(String(v.data || today));
    if (applied.has('forma') && v.forma) setForma(String(v.forma));
    if (applied.has('competencia')) setCompetencia(String(v.competencia || ''));
    if (applied.has('documentoRef')) setDocumentoRef(String(v.documentoRef || ''));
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

  const handleIssueReceipt = (e: FormEvent) => {
    e.preventDefault();
    if (!onUpdateState) return;
    const numVal = Number(valor);
    if (!pagadorNome.trim() || !descricao.trim() || !Number.isFinite(numVal) || numVal <= 0) {
      onNotify('Preencha pagador, descrição e valor maior que zero.');
      return;
    }

    const normAddr = normalizeStructuredAddress(pagadorAddr);
    const hasAddr = hasStructuredAddressData(normAddr);
    const formattedEnd = hasAddr ? formatStructuredAddress(normAddr) : '';
    const resolvedPixTipo = isPixPaymentMethod(forma) ? pixTipo : undefined;
    const resolvedPixChave = isPixPaymentMethod(forma) ? pixChave.trim() || undefined : undefined;

    if (editingRow) {
      const targetId =
        editingRow.source === 'client' ? editingRow.clientReceipt?.id : editingRow.entry?.id;
      if (!targetId) return;
      onUpdateState(
        (prev) =>
          applyReceiptEditToState(prev, {
            source: editingRow.source,
            targetId,
            baixaId: editingRow.baixaId,
            selectedClientId: editingRow.source === 'office' ? selectedClientId : undefined,
            pagadorNome,
            pagadorDoc,
            pagadorTel,
            pagadorEmail,
            pagadorEnd: formattedEnd,
            pagadorEnderecoDetalhado: hasAddr ? normAddr : undefined,
            documentoRef,
            competencia,
            descricao,
            valor: numVal,
            data: data || today,
            forma,
            pixTipo: resolvedPixTipo,
            pixChave: resolvedPixChave,
            observacoes,
          }).nextState,
        `Editou recibo ${editingRow.numero} (${brl(numVal)}) para ${pagadorNome.trim()}`,
      );
      onNotify(`Recibo ${editingRow.numero} atualizado com sucesso.`, true);
      setEditingRow(null);
      setModalOpen(false);
      return;
    }

    const year = Number((data || today).slice(0, 4)) || new Date().getFullYear();

    if (issuerClient) {
      const existingNums = (state.clientIssuedReceipts || [])
        .filter((r) => r.cli === issuerClient.id)
        .map((r) => r.numero);
      const numero = nextClientReceiptNumber(existingNums, year);
      const novo: ClientIssuedReceipt = {
        id: uid(),
        cli: issuerClient.id,
        numero,
        pagadorNome: pagadorNome.trim(),
        pagadorDoc: pagadorDoc.trim() || undefined,
        pagadorTel: pagadorTel.trim() || undefined,
        pagadorEmail: pagadorEmail.trim() || undefined,
        pagadorEnd: formattedEnd || undefined,
        pagadorEnderecoDetalhado: hasAddr ? normAddr : undefined,
        documentoRef: documentoRef.trim() || undefined,
        competencia: competencia.trim() || undefined,
        descricao: descricao.trim(),
        valor: numVal,
        data: data || today,
        forma,
        pixTipo: resolvedPixTipo,
        pixChave: resolvedPixChave,
        observacoes: observacoes.trim() || undefined,
        criadoEm: Date.now(),
      };
      onUpdateState(
        (prev) => ({
          ...prev,
          clientIssuedReceipts: [novo, ...(prev.clientIssuedReceipts || [])],
        }),
        `${issuerClient.nome} emitiu recibo ${novo.numero} (${brl(novo.valor)}) para ${novo.pagadorNome}`,
      );
      onNotify(`Recibo ${novo.numero} emitido com sucesso.`, true);
      setModalOpen(false);
      if (signingSelection.useManualSignature || signingSelection.useDigitalCertificate) {
        const createdRow: UnifiedReceiptRow = {
          id: novo.id,
          numero: novo.numero,
          pagador: novo.pagadorNome,
          descricao: novo.descricao,
          data: novo.data,
          forma: novo.forma,
          valor: novo.valor,
          source: 'client',
          clientReceipt: novo,
          observacoes: novo.observacoes,
        };
        void executeReceiptPdfAction(createdRow, 'download', signingSelection);
      }
      return;
    }

    // Office receipt (registers settled receivable entry with sequential receipt number)
    const nextRn = (state.rn || 0) + 1;
    const numero = `${String(nextRn).padStart(4, '0')}/${year}`;
    const entry: LedgerEntry = {
      id: uid(),
      tipo: 'r',
      desc: descricao.trim(),
      valor: numVal,
      venc: data || today,
      pago: data || today,
      forma,
      pixTipo: resolvedPixTipo,
      pixChave: resolvedPixChave,
      documentoRef: documentoRef.trim() || undefined,
      competencia: competencia.trim() || undefined,
      cli: selectedClientId || null,
      ...(!selectedClientId
        ? {
            avulsoPagador: {
              nome: pagadorNome.trim(),
              doc: pagadorDoc.trim() || undefined,
              tel: pagadorTel.trim() || undefined,
              email: pagadorEmail.trim() || undefined,
              end: formattedEnd || undefined,
              enderecoDetalhado: hasAddr ? normAddr : undefined,
            },
          }
        : {}),
      rnum: numero,
      robs: observacoes.trim() || undefined,
      baixas: [
        {
          id: uid(),
          data: data || today,
          valor: numVal,
          forma,
          rnum: numero,
          robs: observacoes.trim() || undefined,
        },
      ],
    };

    onUpdateState(
      (prev) => ({
        ...prev,
        rn: (prev.rn || 0) + 1,
        l: [entry, ...prev.l],
      }),
      `Emitiu recibo ${numero} (${brl(numVal)}) para ${pagadorNome.trim()}`,
    );
    onNotify(`Recibo ${numero} emitido e registrado.`, true);
    setModalOpen(false);
    if (signingSelection.useManualSignature || signingSelection.useDigitalCertificate) {
      const createdRow: UnifiedReceiptRow = {
        id: entry.id,
        numero,
        pagador: pagadorNome.trim(),
        descricao: entry.desc,
        data: entry.pago || today,
        forma,
        valor: numVal,
        source: 'office',
        entry,
        observacoes: entry.robs,
      };
      void executeReceiptPdfAction(createdRow, 'download', signingSelection);
    }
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

  const executeReceiptPdfAction = async (
    row: UnifiedReceiptRow,
    mode: 'preview' | 'download',
    selection: DocumentSigningSelection,
  ) => {
    setBusyId(row.id);
    try {
      let pdf: GeneratedReceiptPdfResult;
      const signingCompany = issuerClient || undefined;
      if (row.source === 'client' && row.clientReceipt && issuerClient) {
        pdf = await generateClientIssuedReceiptPdf(
          row.clientReceipt,
          issuerClient,
          state.config.prest,
          modelId,
          customAccentHex,
        );
      } else if (row.entry) {
        const cli = row.entry.cli
          ? state.c.find((c) => c.id === row.entry?.cli)
          : undefined;
        const accountant = resolveDocumentAccountant(state);
        pdf = await generateReceiptPdf(
          row.entry,
          cli,
          state.config.prest,
          row.numero,
          {
            amount: row.valor,
            date: row.data,
            forma: row.forma,
            pixTipo: row.entry.pixTipo,
            pixChave: row.entry.pixChave,
            notes: row.observacoes,
            variant: modelId,
            customAccentHex,
            avulsoPayer: row.entry.avulsoPagador,
          },
          accountant,
        );
      } else {
        return;
      }

      let finalBlob = pdf.blob;
      let finalFilename = pdf.filename;
      const signSummary: string[] = [];

      if (selection.useManualSignature || selection.useDigitalCertificate) {
        const resolved = resolveDocumentManualSignature({
          currentUser: signingUser,
          company: signingCompany,
          provider: state.config.prest,
          isInternalOfficeUser,
          preferredScope: selection.manualSignatureScope,
        });
        const resolvedManual = resolved.active;
        const selectedCert =
          hostedCerts.find((c) => c.id === selection.certificateId) || hostedCerts[0] || null;
        const signed = await applyDocumentFinalizationSignatures({
          pdfBlob: pdf.blob,
          filename: pdf.filename,
          useManualSignature: selection.useManualSignature,
          manualSignature: resolvedManual,
          manualPlacement: pdf.manualSignaturePlacement,
          manualBackgroundRgb: pdf.backgroundRgb,
          useDigitalCertificate: selection.useDigitalCertificate,
          digitalPlacement: pdf.digitalSignaturePlacement,
          certificateId: selection.certificateId || selectedCert?.id,
          selectedCertificate: selectedCert,
          signerName:
            resolvedManual?.signerName ||
            signingCompany?.assinaturaManualNome ||
            signingCompany?.nome ||
            state.config.prest.contador ||
            state.config.prest.nome,
          signerDoc: resolvedManual?.signerDoc || signingCompany?.doc || state.config.prest.cpf,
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
            documentLabel: `Recibo nº ${row.numero}`,
            signatureSource: resolvedManual.source,
            signerName: resolvedManual.signerName,
            companyId: signingCompany?.id,
            companyName: signingCompany?.nome || state.config.prest.nome,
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
            ? `Recibo ${row.numero} finalizado e baixado com ${signSummary.join(' + ')}.`
            : `Recibo ${row.numero} baixado em PDF.`,
          true,
        );
      }
    } catch {
      onNotify('Não foi possível gerar o PDF do recibo.');
    } finally {
      setBusyId(null);
    }
  };

  const handlePdfAction = (row: UnifiedReceiptRow, mode: 'preview' | 'download') => {
    setPendingPdfAction({ row, mode });
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-base font-extrabold text-[#0B1F40] dark:text-[#F1F3F8]">
            {issuerClient
              ? `Emissão de Recibos — ${issuerClient.nome}`
              : 'Central de Recibos'}
          </h3>
          <p className="text-xs text-[#4B5A73] dark:text-[#B3BFD3]">
            Emita recibos meia página padronizados em 5 modelos (Padrão, Clássico, Fundo Branco, Colorido e Executivo), com assinatura centralizada e sem bordas.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {!readOnly && onUpdateState && (
            <button
              type="button"
              onClick={openModal}
              className="inline-flex items-center gap-1.5 rounded-xl apex-btn-primary px-4 py-2 text-xs font-bold transition cursor-pointer whitespace-nowrap"
            >
              <Plus className="h-3.5 w-3.5" />
              Emitir recibo
            </button>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <KpiCard
          title="Recibos listados"
          value={String(filtered.length)}
          subtitle={issuerClient ? 'Emitidos pela empresa' : 'Quitações e avulsos'}
          accentColor="#071B2D"
        />
        <KpiCard
          title="Volume emitido"
          value={brl(totalIssued)}
          subtitle="Soma dos recibos exibidos"
          accentColor="#0E7A6D"
        />
        <KpiCard
          title="Última emissão"
          value={filtered[0] ? formatDate(filtered[0].data) : '—'}
          subtitle={filtered[0] ? `Recibo ${filtered[0].numero}` : 'Sem recibos ainda'}
          accentColor="#C9A23A"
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
        const previewRow = filtered[0] || rows[0];
        const previewBrand = issuerClient?.nome || state.config.prest.nome;
        const previewDoc = issuerClient?.doc || state.config.prest.cpf;
        const previewAddr =
          issuerClient?.end ||
          (issuerClient?.enderecoDetalhado
            ? formatStructuredAddress(issuerClient.enderecoDetalhado)
            : '') ||
          state.config.prest.endereco;
        const previewPhone = issuerClient?.tel || state.config.prest.contato;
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
          ? 'Prestador de Serviço'
          : docAccountant?.crc
            ? `${docAccountant.cargo || 'Responsável Técnico'} · ${docAccountant.crc}`
            : docAccountant?.cargo || 'Responsável Técnico';
        return (
          <CommercialDocumentModelStudio
            documentType="recibo"
            modelId={modelId}
            onChangeModel={setModelId}
            customAccentHex={customAccentHex}
            onChangeCustomAccentHex={setCustomAccentHex}
            brandName={previewBrand}
            brandDoc={previewDoc}
            brandAddress={previewAddr}
            brandPhone={previewPhone}
            pixKey={previewPixKey}
            pixTypeLabel={previewPixType}
            signerName={previewSigner}
            signerRole={previewRole}
            manualSignatureUrl={activeManualSig?.imageUrl}
            sampleNumber={previewRow?.numero || '0001/2026'}
            sampleClientName={previewRow?.pagador || 'EMPRESA MODELO LTDA'}
            sampleDescription={
              previewRow?.descricao || 'Honorários contábeis e assessoria empresarial mensal'
            }
            sampleAmount={previewRow?.valor ?? 650}
            sampleDateIso={previewRow?.data || today}
          />
        );
      })()}

      <div className="rounded-2xl border border-[#D4E2EA] dark:border-[#183345] bg-white/95 dark:bg-[#0C1D2E]/92 p-3.5">
        <div className="relative">
          <Search className="h-3.5 w-3.5 text-[#647D92] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            aria-label="Buscar recibos"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar por número do recibo, pagador, descrição ou forma de pagamento..."
            className="w-full rounded-xl border border-[#D4E2EA] dark:border-[#1B384A] bg-[#F3F8FA] dark:bg-[#07131E] pl-8 pr-3 py-1.5 text-sm text-[#071B2D] dark:text-[#EDF4F8]"
          />
        </div>
      </div>

      <div className="rounded-2xl border border-[#D4E2EA] dark:border-[#183345] bg-white/95 dark:bg-[#0C1D2E]/92 overflow-x-auto shadow-[0_6px_22px_-16px_rgba(7,27,45,0.28)]">
        {filtered.length ? (
          <table className="w-full text-sm border-collapse min-w-[700px]">
            <thead>
              <tr className="bg-[#EEF5F8] dark:bg-[#102536] text-left text-xs font-bold uppercase tracking-wider text-[#475A6E] dark:text-[#A9C0D1]">
                <th className="px-4 py-2.5">Recibo</th>
                <th className="px-4 py-2.5">Pagador / Descrição</th>
                <th className="px-4 py-2.5">Data / Forma</th>
                <th className="px-4 py-2.5 text-right">Valor</th>
                <th className="px-4 py-2.5 text-right">Ações</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E0E4EC] dark:divide-[#22314D]">
              {filtered.map((row) => {
                const isBusy = busyId === row.id;
                return (
                  <tr
                    key={row.id}
                    className="hover:bg-[#F8FAFD] dark:hover:bg-[#17263F]/60"
                  >
                    <td className="px-4 py-2.5 font-mono-num font-bold whitespace-nowrap text-[#0B1F40] dark:text-[#F1F3F8]">
                      {row.numero}
                    </td>
                    <td className="px-4 py-2.5">
                      <div className="font-bold text-[#0B1F40] dark:text-[#F1F3F8]">
                        {row.pagador}
                      </div>
                      <div className="text-xs text-[#4B5A73] dark:text-[#B3BFD3]">
                        {row.descricao}
                      </div>
                    </td>
                    <td className="px-4 py-2.5 text-xs whitespace-nowrap text-[#4B5A73] dark:text-[#B3BFD3]">
                      <div className="font-mono-num">{formatDate(row.data)}</div>
                      <div>{row.forma}</div>
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono-num font-bold whitespace-nowrap text-[#0E7A4F] dark:text-[#4CC38A]">
                      {brl(row.valor)}
                    </td>
                    <td className="px-4 py-2.5 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-2.5">
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handlePdfAction(row, 'preview')}
                          className="inline-flex items-center gap-1 text-xs font-bold text-[#0B1F40] dark:text-[#D4A437] hover:underline cursor-pointer disabled:opacity-50"
                        >
                          <Eye className="h-3.5 w-3.5" />
                          Visualizar PDF
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handlePdfAction(row, 'download')}
                          className="inline-flex items-center gap-1 text-xs font-bold text-[#0E7A4F] dark:text-[#4CC38A] hover:underline cursor-pointer disabled:opacity-50"
                        >
                          <Download className="h-3.5 w-3.5" />
                          Baixar
                        </button>
                        {!readOnly && onUpdateState && (
                          <button
                            type="button"
                            onClick={() => openEditModal(row)}
                            title={`Editar recibo ${row.numero}`}
                            aria-label={`Editar recibo ${row.numero}`}
                            className="inline-flex items-center gap-1 text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3] hover:text-[#0B1F40] dark:hover:text-white cursor-pointer"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                            Editar
                          </button>
                        )}
                        {row.source === 'client' &&
                          row.clientReceipt &&
                          !readOnly &&
                          canDelete &&
                          onUpdateState && (
                            <button
                              type="button"
                              onClick={() => setDeleteTarget(row.clientReceipt!)}
                              aria-label={`Excluir recibo ${row.numero}`}
                              className="p-1 text-[#B03A2E] dark:text-[#F07B6E] cursor-pointer"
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
        ) : (
          <div className="p-8 text-center space-y-2">
            <ReceiptText className="h-7 w-7 mx-auto text-[#7D8B9F]" />
            <p className="text-sm font-bold text-[#0B1F40] dark:text-[#F1F3F8]">
              Nenhum recibo encontrado
            </p>
            <p className="text-xs text-[#4B5A73] dark:text-[#B3BFD3]">
              Clique em Emitir recibo para gerar um comprovante profissional em PDF.
            </p>
          </div>
        )}
      </div>

      {/* Issue / Edit Receipt Modal */}
      <Modal
        open={modalOpen}
        onClose={() => {
          setModalOpen(false);
          setEditingRow(null);
        }}
        title={
          editingRow
            ? `Editar recibo ${editingRow.numero}`
            : issuerClient
              ? `Emitir recibo — ${issuerClient.nome}`
              : 'Emitir novo recibo'
        }
        maxWidthClass="max-w-2xl"
      >
        <form onSubmit={handleIssueReceipt} className="space-y-3.5">
          {!readOnly && (
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 rounded-xl border border-[#D4A437]/30 bg-[#FAFBFD] dark:bg-[#0D1A2E] px-3 py-2">
              <div className="min-w-0 flex-1">
                <p className="text-xs font-extrabold text-[#0B1F40] dark:text-[#F1F3F8]">
                  Preenchimento inteligente por voz
                </p>
                <p className="text-[11px] text-[#4B5A73] dark:text-[#B3BFD3]">
                  Dite pagador, CPF/CNPJ, valor, descrição e forma de pagamento para preencher automaticamente.
                </p>
              </div>
              <div className="shrink-0">
                <VoiceFormButton
                  context={voiceContext}
                  onApplyValues={handleApplyVoiceValues}
                  sessionKey={editingRow?.id || 'novo-recibo'}
                  compact
                  onNotify={onNotify}
                  exampleHint="Crie um recibo para João da Silva, CPF 12345678900, no valor de dois mil e quinhentos reais, referente aos serviços de consultoria contábil, recebido hoje por PIX."
                />
              </div>
            </div>
          )}

          {(issuerClient ? companyCustomerChoices.length > 0 : state.c.length > 0) && (
            <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
              {issuerClient
                ? `Selecionar cliente cadastrado de ${issuerClient.nome} (opcional)`
                : 'Selecionar cliente já cadastrado (opcional)'}
              <select
                data-testid="receipt-client-picker"
                value={selectedClientId}
                onChange={(e) => handleSelectClient(e.target.value)}
                className="mt-1 w-full rounded-xl border border-[#D4A437]/50 bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm text-[#0B1F40] dark:text-[#F1F3F8]"
              >
                <option value="">Pagador avulso (preencher manualmente)</option>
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
              Recebemos de (Pagador) *
              <input
                type="text"
                required
                data-testid="receipt-payer-name"
                value={pagadorNome}
                onChange={(e) => setPagadorNome(e.target.value)}
                placeholder="Nome completo ou Razão Social"
                className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal text-[#0B1F40] dark:text-[#F1F3F8]"
              />
            </label>
            <TypedDocumentInput
              label={pagadorDocType === 'cnpj' ? 'CNPJ do pagador' : 'CPF do pagador'}
              docType={pagadorDocType}
              onDocTypeChange={(next) => {
                if (next === 'cnpj' || next === 'cpf') setPagadorDocType(next);
              }}
              allowedTypes={['cpf', 'cnpj']}
              value={pagadorDoc}
              onChange={setPagadorDoc}
              onLookupRfb={
                pagadorDocType === 'cnpj'
                  ? async () => {
                      setPagadorRfbLoading(true);
                      try {
                        const res = await lookupCnpjReceitaFederal(pagadorDoc);
                        if (!res.ok) {
                          onNotify(res.message);
                          return;
                        }
                        setPagadorDoc(res.data.cnpj);
                        if (res.data.razaoSocial) setPagadorNome(res.data.razaoSocial);
                        if (res.data.telefone) {
                          const pk = detectPhoneKind(res.data.telefone);
                          setPagadorPhoneKind(pk);
                          setPagadorTel(formatBrPhone(res.data.telefone, pk));
                        }
                        if (res.data.email) setPagadorEmail(res.data.email);
                        if (res.data.endereco) setPagadorAddr(normalizeStructuredAddress(res.data.endereco));
                        onNotify(`Pagador carregado da Receita Federal (${res.data.razaoSocial}).`, true);
                      } finally {
                        setPagadorRfbLoading(false);
                      }
                    }
                  : undefined
              }
              lookupLoading={pagadorRfbLoading}
              lookupLabel="RFB"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <TypedPhoneInput
              label="Telefone / WhatsApp"
              phoneKind={pagadorPhoneKind}
              onPhoneKindChange={setPagadorPhoneKind}
              value={pagadorTel}
              onChange={setPagadorTel}
            />
            <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
              E-mail do pagador
              <input
                type="email"
                data-testid="receipt-payer-email"
                value={pagadorEmail}
                onChange={(e) => setPagadorEmail(e.target.value)}
                placeholder="financeiro@cliente.com.br"
                className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal text-[#0B1F40] dark:text-[#F1F3F8]"
              />
            </label>
          </div>

          <AddressFields
            value={pagadorAddr}
            onChange={setPagadorAddr}
            compact
            showSummaryPreview
            title="Endereço do pagador"
          />

          {/* Modelos de descrição por atividade / nicho */}
          <div
            data-testid="receipt-niche-templates"
            className="rounded-xl border border-[#DCE5F2] dark:border-[#22314D] bg-[#FAFBFD] dark:bg-[#0A1424]/70 p-3 space-y-2"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-wider text-[#0B1F40] dark:text-[#F1F3F8]">
                <Sparkles className="h-3.5 w-3.5 text-[#C9A23A]" />
                Modelos de descrição por atividade / nicho
              </span>
              <select
                aria-label="Atividade ou nicho da empresa"
                data-testid="receipt-niche-select"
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
              {receiptDescTemplates.map((tpl) => (
                <button
                  key={tpl.id}
                  type="button"
                  data-testid={`receipt-tpl-${tpl.id}`}
                  onClick={() => setDescricao(tpl.text)}
                  className="rounded-lg border border-[#D4E2EA] dark:border-[#22314D] bg-white dark:bg-[#111F36] hover:border-[#D4A437] hover:bg-[#FDFBF5] dark:hover:bg-[#1A2842] px-2.5 py-1 text-[11px] font-semibold text-[#0B1F40] dark:text-[#DCE6F5] transition cursor-pointer"
                >
                  {tpl.label}
                </button>
              ))}
            </div>
          </div>

          <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
            Referente a (Descrição do serviço/pagamento) *
            <input
              type="text"
              required
              data-testid="receipt-description"
              value={descricao}
              onChange={(e) => setDescricao(e.target.value)}
              placeholder="Ex.: Consultoria empresarial referente ao mês vigente"
              className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal text-[#0B1F40] dark:text-[#F1F3F8]"
            />
          </label>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
              Valor (R$) *
              <input
                type="number"
                required
                min="0.01"
                step="0.01"
                data-testid="receipt-value"
                value={valor}
                onChange={(e) => setValor(e.target.value)}
                placeholder="0,00"
                className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-mono-num text-[#0B1F40] dark:text-[#F1F3F8]"
              />
            </label>
            <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
              Data do recebimento
              <input
                type="date"
                value={data}
                onChange={(e) => setData(e.target.value)}
                className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-mono-num text-[#0B1F40] dark:text-[#F1F3F8]"
              />
            </label>
          </div>

          <PaymentMethodField
            method={forma}
            onMethodChange={setForma}
            pixType={pixTipo}
            onPixTypeChange={setPixTipo}
            pixKey={pixChave}
            onPixKeyChange={setPixChave}
            provider={state.config.prest}
            issuerClient={issuerClient}
            testIdPrefix="receipt-payment"
            onSavePixToRegistry={onUpdateState ? handleSavePixToRegistry : undefined}
          />

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
              Nº Documento / NF / Referência
              <input
                type="text"
                data-testid="receipt-docref"
                value={documentoRef}
                onChange={(e) => setDocumentoRef(e.target.value)}
                placeholder="Ex.: NF-00182 ou Contrato CTR-0001"
                className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-mono-num font-normal text-[#0B1F40] dark:text-[#F1F3F8]"
              />
            </label>
            <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
              Competência
              <input
                type="month"
                value={competencia}
                onChange={(e) => setCompetencia(e.target.value)}
                className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal text-[#0B1F40] dark:text-[#F1F3F8]"
              />
            </label>
          </div>

          <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
            Observações (opcional)
            <textarea
              rows={2}
              value={observacoes}
              onChange={(e) => setObservacoes(e.target.value)}
              placeholder="Informações complementares que aparecerão no recibo"
              className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal text-[#0B1F40] dark:text-[#F1F3F8]"
            />
          </label>

          <DocumentSigningOptionsPanel
            company={issuerClient}
            provider={state.config.prest}
            value={signingSelection}
            onChange={setSigningSelection}
            onQuickSaveManualSignature={onUpdateState ? handleQuickSaveManualSignature : undefined}
            onCertificatesLoaded={setHostedCerts}
            title="Assinatura ao finalizar o recibo"
            compact
            testIdPrefix="receipt-signing"
            onNotify={onNotify}
          />

          <div className="flex justify-end gap-2 pt-2 border-t border-[#E0E4EC] dark:border-[#22314D]">
            <button
              type="button"
              onClick={() => {
                setModalOpen(false);
                setEditingRow(null);
              }}
              className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] px-4 py-2 text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3] cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              data-testid="receipt-submit-btn"
              className="rounded-xl apex-btn-primary px-5 py-2 text-xs font-bold hover:brightness-110 cursor-pointer"
            >
              {editingRow
                ? 'Salvar alterações'
                : signingSelection.useManualSignature || signingSelection.useDigitalCertificate
                  ? 'Finalizar e assinar recibo'
                  : 'Emitir recibo'}
            </button>
          </div>
        </form>
      </Modal>

      <DocumentFinalizeSignModal
        open={Boolean(pendingPdfAction)}
        onClose={() => setPendingPdfAction(null)}
        documentTitle={pendingPdfAction ? `Recibo ${pendingPdfAction.row.numero}` : 'Recibo'}
        documentSubtitle={
          pendingPdfAction
            ? `Pagador: ${pendingPdfAction.row.pagador} · Valor: ${brl(pendingPdfAction.row.valor)}. Marque se deseja aplicar assinatura manual e/ou Certificado Digital da empresa.`
            : undefined
        }
        actionLabel={
          pendingPdfAction?.mode === 'preview'
            ? 'Finalizar e Visualizar PDF'
            : 'Finalizar e Baixar PDF'
        }
        busy={Boolean(pendingPdfAction && busyId === pendingPdfAction.row.id)}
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
          void executeReceiptPdfAction(target.row, target.mode, signingSelection);
        }}
      />

      <ConfirmDeleteModal
        open={Boolean(deleteTarget)}
        description={
          deleteTarget
            ? `Excluir o recibo ${deleteTarget.numero} (${deleteTarget.pagadorNome})?`
            : undefined
        }
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => {
          if (deleteTarget && onUpdateState) {
            onUpdateState(
              (prev) => ({
                ...prev,
                clientIssuedReceipts: (prev.clientIssuedReceipts || []).filter(
                  (r) => r.id !== deleteTarget.id,
                ),
              }),
              `Excluiu recibo ${deleteTarget.numero} de ${issuerClient?.nome || 'cliente'}`,
            );
            onNotify(`Recibo ${deleteTarget.numero} excluído.`, true);
          }
          setDeleteTarget(null);
        }}
      />
    </div>
  );
}
