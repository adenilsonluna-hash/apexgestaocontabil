import { FormEvent, useMemo, useState } from 'react';
import {
  Building2,
  CreditCard,
  Download,
  Edit3,
  Eye,
  FileDown,
  FileText,
  Globe,
  Landmark,
  Mail,
  MapPin,
  Phone,
  Plus,
  Search,
  ShieldCheck,
  Trash2,
  Truck,
  UserCheck,
} from 'lucide-react';
import {
  AppState,
  PixKeyType,
  StructuredAddress,
  Supplier,
  SupplierAccountType,
  SupplierCategory,
  SupplierPersonType,
  SupplierStatus,
} from '../types/apex';
import {
  createEmptyAddress,
  hasStructuredAddressData,
  normalizeStructuredAddress,
  resolveAddressForEdit,
} from '../utils/address';
import { detectPhoneKind } from '../utils/brDocuments';
import { buildPdfPreviewTarget } from '../utils/confirmDelete';
import { PAYMENT_METHODS, getClientName } from '../utils/finance';
import { brl, formatDate, todayIso, uid } from '../utils/format';
import { isSelfOfficeClient, SELF_OFFICE_CLIENT_ID } from '../utils/selfOfficeClient';
import { triggerDownload } from '../utils/storage';
import {
  SUPPLIER_ACCOUNT_TYPES,
  SUPPLIER_CATEGORIES,
  SUPPLIER_PAYMENT_TERMS,
  SUPPLIER_STATUS_META,
  SUPPLIER_TAX_REGIMES,
  buildSupplierKpis,
  buildSuppliersCsv,
  computeSupplierPayablesSummary,
  filterSuppliers,
  generateNextSupplierCode,
  getSupplierCategoryLabel,
  getSupplierCategoryShortLabel,
  getSupplierRegimeLabel,
  getSupplierRetentionsList,
  normalizeSupplierRecord,
  validateSupplierInput,
} from '../utils/suppliers';
import { generateSupplierSheetPdf } from '../utils/supplierPdf';
import { AddressFields } from './AddressFields';
import { useConfirmAction } from './ConfirmDialogContext';
import { PreviewTarget } from './FilePreviewModal';
import { TypedDocumentInput, TypedPhoneInput } from './MaskedInputs';
import { Modal } from './Modal';
import { KpiCard, StatusLabel } from './StatusBadge';
import { UnifiedReportModal } from './UnifiedReportModal';

export type SuppliersWorkspaceMode = 'office' | 'client_area' | 'portal';

interface SuppliersWorkspaceProps {
  state: AppState;
  mode?: SuppliersWorkspaceMode;
  /** When set (client_area or portal), strictly scopes all suppliers to this company. */
  scopeClientId?: string;
  /** Optional active company filter in office mode. */
  activeClientId?: string;
  actorName?: string;
  canCreate?: boolean;
  canEdit?: boolean;
  canDelete?: boolean;
  readOnly?: boolean;
  /** In client_area mode, shows whether Fornecedores is liberated in the client portal and lets the office toggle it directly. */
  portalFeatureEnabled?: boolean;
  onTogglePortalFeature?: (enabled: boolean) => void;
  onUpdateState: (updater: (prev: AppState) => AppState, auditAction?: string) => void;
  onPreviewFile?: (target: PreviewTarget) => void;
  onNotify: (msg: string, isOk?: boolean) => void;
}

type FormSectionTab = 'identificacao' | 'contato' | 'bancario';

const PIX_KEY_OPTIONS: Array<{ value: PixKeyType; label: string }> = [
  { value: 'cnpj', label: 'CNPJ' },
  { value: 'cpf', label: 'CPF' },
  { value: 'email', label: 'E-mail' },
  { value: 'celular', label: 'Celular' },
  { value: 'aleatoria', label: 'Chave Aleatória' },
];

export function SuppliersWorkspace({
  state,
  mode = 'office',
  scopeClientId,
  activeClientId = '',
  actorName = 'Usuário',
  canCreate = true,
  canEdit = true,
  canDelete = true,
  readOnly = false,
  portalFeatureEnabled,
  onTogglePortalFeature,
  onUpdateState,
  onPreviewFile,
  onNotify,
}: SuppliersWorkspaceProps) {
  const { confirmDelete } = useConfirmAction();
  const isPortal = mode === 'portal';
  const isClientArea = mode === 'client_area';
  const [reportModalOpen, setReportModalOpen] = useState(false);
  const resolvedScopedClient = useMemo(
    () =>
      scopeClientId
        ? state.c.find((c) => c.id === scopeClientId) || null
        : activeClientId
          ? state.c.find((c) => c.id === activeClientId) || null
          : null,
    [scopeClientId, activeClientId, state.c],
  );
  const supplierReportContext = resolvedScopedClient
    ? isSelfOfficeClient(resolvedScopedClient)
      ? 'apex_proprio'
      : isPortal
        ? 'area_cliente'
        : 'escritorio_em_nome_cliente'
    : 'escritorio_interno';
  const isOffice = mode === 'office';

  const effectiveCanCreate = !readOnly && canCreate;
  const effectiveCanEdit = !readOnly && canEdit;
  const effectiveCanDelete = !readOnly && canDelete;

  // Filters
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<SupplierCategory | 'todas'>('todas');
  const [statusFilter, setStatusFilter] = useState<SupplierStatus | 'todos'>('todos');
  const [companyFilter, setCompanyFilter] = useState<string>('');

  // Modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [editingSupplier, setEditingSupplier] = useState<Supplier | null>(null);
  const [formTab, setFormTab] = useState<FormSectionTab>('identificacao');
  const [formErrors, setFormErrors] = useState<string[]>([]);

  // Detail modal
  const [viewingSupplier, setViewingSupplier] = useState<Supplier | null>(null);

  // Form fields — 1. Identificação & Fiscal
  const [fTipoPessoa, setFTipoPessoa] = useState<SupplierPersonType>('pj');
  const [fCodigo, setFCodigo] = useState('');
  const [fRazaoSocial, setFRazaoSocial] = useState('');
  const [fNomeFantasia, setFNomeFantasia] = useState('');
  const [fDocumento, setFDocumento] = useState('');
  const [fCategoria, setFCategoria] = useState<SupplierCategory>('mercadorias');
  const [fStatus, setFStatus] = useState<SupplierStatus>('ativo');
  const [fCli, setFCli] = useState<string>(scopeClientId || activeClientId || SELF_OFFICE_CLIENT_ID);
  const [fVisivelPortal, setFVisivelPortal] = useState<boolean>(true);
  const [fIe, setFIe] = useState('');
  const [fIm, setFIm] = useState('');
  const [fRegime, setFRegime] = useState<
    NonNullable<NonNullable<Supplier['dadosFiscais']>['regimeTributario']> | ''
  >('simples_nacional');
  const [fCnae, setFCnae] = useState('');
  const [fRetIss, setFRetIss] = useState(false);
  const [fRetIrrf, setFRetIrrf] = useState(false);
  const [fRetCsrf, setFRetCsrf] = useState(false);
  const [fRetInss, setFRetInss] = useState(false);
  const [fContaContabil, setFContaContabil] = useState('');
  const [fCentroCusto, setFCentroCusto] = useState('');

  // Form fields — 2. Contato & Endereço
  const [fContatoNome, setFContatoNome] = useState('');
  const [fContatoCargo, setFContatoCargo] = useState('');
  const [fTelKind, setFTelKind] = useState<'celular' | 'fixo'>('fixo');
  const [fTelefone, setFTelefone] = useState('');
  const [fWhatsKind, setFWhatsKind] = useState<'celular' | 'fixo'>('celular');
  const [fWhatsapp, setFWhatsapp] = useState('');
  const [fEmail, setFEmail] = useState('');
  const [fEmailFin, setFEmailFin] = useState('');
  const [fSite, setFSite] = useState('');
  const [fAddr, setFAddr] = useState<StructuredAddress>(createEmptyAddress());

  // Form fields — 3. Bancário, PIX & Condições
  const [fBanco, setFBanco] = useState('');
  const [fAgencia, setFAgencia] = useState('');
  const [fConta, setFConta] = useState('');
  const [fTipoConta, setFTipoConta] = useState<SupplierAccountType>('corrente');
  const [fTitular, setFTitular] = useState('');
  const [fPixTipo, setFPixTipo] = useState<PixKeyType>('cnpj');
  const [fPixChave, setFPixChave] = useState('');
  const [fFormaPgto, setFFormaPgto] = useState('Pix');
  const [fPrazo, setFPrazo] = useState('30 dias');
  const [fDiaVenc, setFDiaVenc] = useState('');
  const [fLimiteCredito, setFLimiteCredito] = useState('');
  const [fCondicoes, setFCondicoes] = useState('');
  const [fObs, setFObs] = useState('');

  const allSuppliers = useMemo(() => state.suppliers || [], [state.suppliers]);

  const effectiveCompanyScope = scopeClientId || (isOffice ? companyFilter || activeClientId : '');

  const scopedSuppliers = useMemo(
    () =>
      filterSuppliers(allSuppliers, {
        companyId: effectiveCompanyScope || undefined,
        portalOnly: isPortal,
      }),
    [allSuppliers, effectiveCompanyScope, isPortal],
  );

  const visibleSuppliers = useMemo(
    () =>
      filterSuppliers(scopedSuppliers, {
        search,
        category: categoryFilter,
        status: statusFilter,
      }),
    [scopedSuppliers, search, categoryFilter, statusFilter],
  );

  const kpis = useMemo(
    () => buildSupplierKpis(scopedSuppliers, state.l, state.clientFinancialBills),
    [scopedSuppliers, state.l, state.clientFinancialBills],
  );

  const resolveCompanyLabel = (cliId?: string): string => {
    if (!cliId || cliId === SELF_OFFICE_CLIENT_ID) {
      return state.config.prest.nome || 'Escritório (APEX)';
    }
    return getClientName(state.c, cliId);
  };

  const resetForm = (editing?: Supplier | null) => {
    setFormErrors([]);
    setFormTab('identificacao');
    if (editing) {
      setEditingSupplier(editing);
      setFTipoPessoa(editing.tipoPessoa || 'pj');
      setFCodigo(editing.codigo || '');
      setFRazaoSocial(editing.razaoSocial || '');
      setFNomeFantasia(editing.nomeFantasia || '');
      setFDocumento(editing.documento || '');
      setFCategoria(editing.categoria || 'servicos');
      setFStatus(editing.status || 'ativo');
      setFCli(scopeClientId || editing.cli || activeClientId || SELF_OFFICE_CLIENT_ID);
      setFVisivelPortal(editing.visivelPortal ?? true);
      setFIe(editing.dadosFiscais?.inscricaoEstadual || '');
      setFIm(editing.dadosFiscais?.inscricaoMunicipal || '');
      setFRegime(editing.dadosFiscais?.regimeTributario || '');
      setFCnae(editing.dadosFiscais?.cnaePrincipal || '');
      setFRetIss(Boolean(editing.dadosFiscais?.retencaoIss));
      setFRetIrrf(Boolean(editing.dadosFiscais?.retencaoIrrf));
      setFRetCsrf(Boolean(editing.dadosFiscais?.retencaoCsrf));
      setFRetInss(Boolean(editing.dadosFiscais?.retencaoInss));
      setFContaContabil(editing.dadosFiscais?.contaContabilSugerida || '');
      setFCentroCusto(editing.dadosFiscais?.centroCustoPadrao || '');

      setFContatoNome(editing.contatoNome || '');
      setFContatoCargo(editing.contatoCargo || '');
      setFTelefone(editing.telefone || '');
      setFTelKind(detectPhoneKind(editing.telefone || ''));
      setFWhatsapp(editing.whatsapp || '');
      setFWhatsKind(detectPhoneKind(editing.whatsapp || '') || 'celular');
      setFEmail(editing.email || '');
      setFEmailFin(editing.emailFinanceiro || '');
      setFSite(editing.site || '');
      setFAddr(resolveAddressForEdit(editing.enderecoDetalhado, editing.endereco));

      setFBanco(editing.dadosBancarios?.banco || '');
      setFAgencia(editing.dadosBancarios?.agencia || '');
      setFConta(editing.dadosBancarios?.conta || '');
      setFTipoConta(editing.dadosBancarios?.tipoConta || 'corrente');
      setFTitular(editing.dadosBancarios?.titular || '');
      setFPixTipo(editing.dadosBancarios?.pixTipo || 'cnpj');
      setFPixChave(editing.dadosBancarios?.pixChave || '');
      setFFormaPgto(editing.dadosBancarios?.formaPagamentoPadrao || 'Pix');
      setFPrazo(editing.dadosBancarios?.prazoPadrao || '30 dias');
      setFDiaVenc(
        editing.dadosBancarios?.diaVencimentoPadrao
          ? String(editing.dadosBancarios.diaVencimentoPadrao)
          : '',
      );
      setFLimiteCredito(
        editing.dadosBancarios?.limiteCredito ? String(editing.dadosBancarios.limiteCredito) : '',
      );
      setFCondicoes(editing.condicoesComerciais || '');
      setFObs(editing.observacoes || '');
    } else {
      setEditingSupplier(null);
      setFTipoPessoa('pj');
      setFCodigo(generateNextSupplierCode(allSuppliers));
      setFRazaoSocial('');
      setFNomeFantasia('');
      setFDocumento('');
      setFCategoria('mercadorias');
      setFStatus('ativo');
      setFCli(scopeClientId || companyFilter || activeClientId || SELF_OFFICE_CLIENT_ID);
      setFVisivelPortal(true);
      setFIe('');
      setFIm('');
      setFRegime('simples_nacional');
      setFCnae('');
      setFRetIss(false);
      setFRetIrrf(false);
      setFRetCsrf(false);
      setFRetInss(false);
      setFContaContabil('');
      setFCentroCusto('');

      setFContatoNome('');
      setFContatoCargo('');
      setFTelefone('');
      setFTelKind('fixo');
      setFWhatsapp('');
      setFWhatsKind('celular');
      setFEmail('');
      setFEmailFin('');
      setFSite('');
      setFAddr(createEmptyAddress());

      setFBanco('');
      setFAgencia('');
      setFConta('');
      setFTipoConta('corrente');
      setFTitular('');
      setFPixTipo('cnpj');
      setFPixChave('');
      setFFormaPgto('Pix');
      setFPrazo('30 dias');
      setFDiaVenc('');
      setFLimiteCredito('');
      setFCondicoes('');
      setFObs('');
    }
  };

  const openCreateModal = () => {
    resetForm(null);
    setModalOpen(true);
  };

  const openEditModal = (supplier: Supplier) => {
    resetForm(supplier);
    setModalOpen(true);
  };

  const handleSaveSupplier = (e: FormEvent) => {
    e.preventDefault();
    const targetCli = scopeClientId || fCli || SELF_OFFICE_CLIENT_ID;
    const cleanAddr = hasStructuredAddressData(fAddr)
      ? normalizeStructuredAddress(fAddr)
      : undefined;
    const parsedDay = Number(fDiaVenc);
    const parsedLimit = Number(String(fLimiteCredito).replace(',', '.'));

    const candidate: Omit<Supplier, 'id' | 'codigo' | 'criadoEm'> & {
      id: string;
      codigo?: string;
      criadoEm?: string;
    } = {
      id: editingSupplier?.id || `sup-${uid()}`,
      codigo: editingSupplier?.codigo || fCodigo || generateNextSupplierCode(allSuppliers),
      cli: targetCli,
      visivelPortal: isPortal ? true : fVisivelPortal,
      tipoPessoa: fTipoPessoa,
      razaoSocial: fRazaoSocial,
      nomeFantasia: fNomeFantasia,
      documento: fDocumento,
      categoria: fCategoria,
      status: fStatus,
      contatoNome: fContatoNome,
      contatoCargo: fContatoCargo,
      telefone: fTelefone,
      whatsapp: fWhatsapp,
      email: fEmail,
      emailFinanceiro: fEmailFin,
      site: fSite,
      enderecoDetalhado: cleanAddr,
      dadosBancarios: {
        banco: fBanco.trim() || undefined,
        agencia: fAgencia.trim() || undefined,
        conta: fConta.trim() || undefined,
        tipoConta: fTipoConta,
        titular: fTitular.trim() || undefined,
        pixTipo: fPixChave.trim() ? fPixTipo : undefined,
        pixChave: fPixChave.trim() || undefined,
        formaPagamentoPadrao: fFormaPgto || undefined,
        prazoPadrao: fPrazo || undefined,
        diaVencimentoPadrao:
          Number.isFinite(parsedDay) && parsedDay >= 1 && parsedDay <= 31 ? parsedDay : undefined,
        limiteCredito: Number.isFinite(parsedLimit) && parsedLimit > 0 ? parsedLimit : undefined,
      },
      dadosFiscais: {
        inscricaoEstadual: fIe.trim() || undefined,
        inscricaoMunicipal: fIm.trim() || undefined,
        regimeTributario: fRegime || undefined,
        cnaePrincipal: fCnae.trim() || undefined,
        retencaoIss: fRetIss,
        retencaoIrrf: fRetIrrf,
        retencaoCsrf: fRetCsrf,
        retencaoInss: fRetInss,
        contaContabilSugerida: fContaContabil.trim() || undefined,
        centroCustoPadrao: fCentroCusto.trim() || undefined,
      },
      condicoesComerciais: fCondicoes,
      observacoes: fObs,
      origem: editingSupplier?.origem || (isPortal ? 'cliente' : 'escritorio'),
      criadoEm: editingSupplier?.criadoEm,
      criadoPor: editingSupplier?.criadoPor || actorName,
    };

    const validation = validateSupplierInput(candidate, allSuppliers, editingSupplier?.id);
    if (!validation.valid) {
      setFormErrors(validation.errors);
      setFormTab('identificacao');
      return;
    }

    const nowIso = todayIso();
    const saved = normalizeSupplierRecord(candidate, allSuppliers, nowIso);
    const companyLabel = resolveCompanyLabel(saved.cli);

    onUpdateState(
      (prev) => {
        const list = prev.suppliers || [];
        const exists = list.some((s) => s.id === saved.id);
        return {
          ...prev,
          suppliers: exists ? list.map((s) => (s.id === saved.id ? saved : s)) : [saved, ...list],
        };
      },
      editingSupplier
        ? `Atualizou fornecedor ${saved.codigo} (${saved.razaoSocial}) · ${companyLabel}`
        : `Cadastrou fornecedor ${saved.codigo} (${saved.razaoSocial}) · ${companyLabel}`,
    );

    if (viewingSupplier?.id === saved.id) {
      setViewingSupplier(saved);
    }

    setModalOpen(false);
    onNotify(
      editingSupplier
        ? `Fornecedor "${saved.razaoSocial}" atualizado com sucesso.`
        : `Fornecedor ${saved.codigo} ("${saved.razaoSocial}") cadastrado com sucesso.`,
      true,
    );
  };

  const handleRequestDelete = async (supplier: Supplier) => {
    if (!effectiveCanDelete) return;
    const payables = computeSupplierPayablesSummary(
      supplier,
      state.l,
      state.clientFinancialBills,
    );
    const accepted = await confirmDelete({
      entityLabel: 'Fornecedor',
      itemName: `${supplier.codigo} · ${supplier.razaoSocial}`,
      amount: payables.openAmount > 0 ? payables.openAmount : undefined,
      details:
        payables.openCount > 0
          ? `Existem ${payables.openCount} título(s) em aberto (${brl(payables.openAmount)}) associados a este fornecedor. Os lançamentos financeiros serão mantidos, mas o cadastro do fornecedor será removido.`
          : 'O cadastro completo, dados bancários e retenções deste fornecedor serão removidos permanentemente.',
    });
    if (!accepted) return;
    onUpdateState(
      (prev) => ({
        ...prev,
        suppliers: (prev.suppliers || []).filter((item) => item.id !== supplier.id),
      }),
      `Excluiu fornecedor ${supplier.codigo} (${supplier.razaoSocial})`,
    );
    if (viewingSupplier?.id === supplier.id) {
      setViewingSupplier(null);
    }
    onNotify(`Fornecedor "${supplier.razaoSocial}" excluído.`, true);
  };

  const handlePreviewSupplierPdf = (supplier: Supplier) => {
    try {
      const payables = computeSupplierPayablesSummary(
        supplier,
        state.l,
        state.clientFinancialBills,
      );
      const supplierClient =
        (supplier.cli ? state.c.find((c) => c.id === supplier.cli) : null) || resolvedScopedClient;
      const sheetContext = supplierClient
        ? isSelfOfficeClient(supplierClient)
          ? 'apex_proprio'
          : isPortal
            ? 'area_cliente'
            : 'escritorio_em_nome_cliente'
        : 'escritorio_interno';
      const { blob, filename, validationCode } = generateSupplierSheetPdf({
        supplier,
        companyName: resolveCompanyLabel(supplier.cli),
        provider: state.config.prest,
        payables,
        client: supplierClient,
        context: sheetContext,
        actorName,
      });
      if (onPreviewFile) {
        onPreviewFile({
          ...buildPdfPreviewTarget({ name: filename, blob }),
          meta: {
            companyName: supplierClient?.nome || resolveCompanyLabel(supplier.cli),
            validationCode,
            emittedBy: actorName,
          },
        });
      } else {
        triggerDownload(filename, blob);
      }
    } catch {
      onNotify('Não foi possível gerar a visualização em PDF do fornecedor.');
    }
  };

  const handleDownloadSupplierPdf = (supplier: Supplier) => {
    try {
      const payables = computeSupplierPayablesSummary(
        supplier,
        state.l,
        state.clientFinancialBills,
      );
      const supplierClient =
        (supplier.cli ? state.c.find((c) => c.id === supplier.cli) : null) || resolvedScopedClient;
      const sheetContext = supplierClient
        ? isSelfOfficeClient(supplierClient)
          ? 'apex_proprio'
          : isPortal
            ? 'area_cliente'
            : 'escritorio_em_nome_cliente'
        : 'escritorio_interno';
      const { blob, filename } = generateSupplierSheetPdf({
        supplier,
        companyName: resolveCompanyLabel(supplier.cli),
        provider: state.config.prest,
        payables,
        client: supplierClient,
        context: sheetContext,
        actorName,
      });
      triggerDownload(filename, blob);
      onNotify(`Ficha em PDF "${filename}" baixada com sucesso.`, true);
    } catch {
      onNotify('Não foi possível baixar a ficha em PDF do fornecedor.');
    }
  };

  const handleExportCsv = () => {
    if (visibleSuppliers.length === 0) {
      onNotify('Nenhum fornecedor visível para exportar.');
      return;
    }
    const csv = buildSuppliersCsv(visibleSuppliers, resolveCompanyLabel);
    const blob = new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8' });
    triggerDownload(`Fornecedores_${todayIso()}.csv`, blob);
    onNotify(`Exportação CSV com ${visibleSuppliers.length} fornecedor(es) concluída.`, true);
  };

  const viewingPayables = viewingSupplier
    ? computeSupplierPayablesSummary(viewingSupplier, state.l, state.clientFinancialBills)
    : null;

  return (
    <div className="space-y-4" data-testid="suppliers-workspace">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <Truck className="h-5 w-5 text-[#0F766E] dark:text-[#2DD4BF] shrink-0" />
            <h2 className="font-display text-lg font-extrabold tracking-tight text-[#0B1F40] dark:text-white truncate">
              {isPortal
                ? 'Fornecedores da Empresa'
                : isClientArea
                  ? `Fornecedores · ${resolveCompanyLabel(scopeClientId)}`
                  : 'Cadastro de Fornecedores'}
            </h2>
          </div>
          <p className="mt-0.5 text-xs text-[#4B5A73] dark:text-[#9DB2CE]">
            {isPortal
              ? 'Base exclusiva de fornecedores, dados bancários, chaves PIX e contatos da sua empresa.'
              : 'Cadastro completo com identificação fiscal, endereço, dados bancários/PIX, retenções e vínculo com Contas a Pagar.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {isClientArea && onTogglePortalFeature && (
            <button
              type="button"
              data-testid="suppliers-toggle-portal-btn"
              onClick={() => onTogglePortalFeature(!portalFeatureEnabled)}
              className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-bold transition cursor-pointer whitespace-nowrap ${
                portalFeatureEnabled
                  ? 'border-[#0E7A4F]/40 bg-[#ECFDF5] dark:bg-[#0E7A4F]/20 text-[#0E7A4F] dark:text-[#4CC38A]'
                  : 'border-[#D8E1EE] dark:border-[#1B3050] bg-white dark:bg-[#0D1B33] text-[#4B5A73] dark:text-[#B3BFD3] hover:border-[#0D9488]'
              }`}
            >
              <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
              <span>
                {portalFeatureEnabled
                  ? 'Liberado no Portal do Cliente'
                  : 'Liberar no Portal do Cliente'}
              </span>
            </button>
          )}

          <button
            type="button"
            data-testid="suppliers-report-btn"
            onClick={() => setReportModalOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#D8E1EE] dark:border-[#1B3050] bg-white dark:bg-[#0D1B33] px-3 py-2 text-xs font-bold text-[#0B1F40] dark:text-[#E2E8F0] hover:border-[#0D9488] transition cursor-pointer whitespace-nowrap"
          >
            <FileText className="h-3.5 w-3.5 shrink-0 text-[#0D7B7B] dark:text-[#5EEAD4]" />
            <span>Relatório PDF</span>
          </button>

          <button
            type="button"
            data-testid="suppliers-export-csv-btn"
            onClick={handleExportCsv}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#D8E1EE] dark:border-[#1B3050] bg-white dark:bg-[#0D1B33] px-3 py-2 text-xs font-bold text-[#0B1F40] dark:text-[#E2E8F0] hover:border-[#0D9488] transition cursor-pointer whitespace-nowrap"
          >
            <FileDown className="h-3.5 w-3.5 shrink-0" />
            <span>Exportar CSV</span>
          </button>

          {effectiveCanCreate && (
            <button
              type="button"
              data-testid="suppliers-new-btn"
              onClick={openCreateModal}
              className="inline-flex items-center gap-1.5 rounded-xl apex-btn-gold px-3.5 py-2 text-xs font-extrabold cursor-pointer whitespace-nowrap shadow-xs"
            >
              <Plus className="h-4 w-4 shrink-0" />
              <span>Novo fornecedor</span>
            </button>
          )}
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <KpiCard
          title="Fornecedores cadastrados"
          value={String(kpis.total)}
          subtitle={`${kpis.ativos} ativo(s) · ${kpis.comPix} com PIX`}
        />
        <KpiCard
          title="Ativos e homologados"
          value={String(kpis.ativos)}
          subtitle="Prontos para compras e pagamentos"
          accentColor="#0E7A4F"
        />
        <KpiCard
          title="Em homologação"
          value={String(kpis.homologacao)}
          subtitle={
            kpis.bloqueadosOuInativos > 0
              ? `${kpis.bloqueadosOuInativos} inativo(s)/bloqueado(s)`
              : 'Nenhum bloqueado'
          }
          accentColor="#B86E00"
        />
        <KpiCard
          title="Em aberto (Contas a Pagar)"
          value={brl(kpis.totalEmAberto)}
          subtitle="Vinculado aos fornecedores listados"
          accentColor="#0F766E"
        />
      </div>

      {/* Filter Bar */}
      <div className="rounded-2xl border border-[#D8E1EE] dark:border-[#1B3050] bg-white dark:bg-[#0D1B33] p-3.5 shadow-[0_8px_22px_-18px_rgba(6,17,36,0.28)]">
        <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5 items-center">
          <div className={`relative ${isOffice && !activeClientId ? 'md:col-span-4' : 'md:col-span-5'}`}>
            <Search
              className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-[#64748B]"
              aria-hidden="true"
            />
            <input
              type="text"
              data-testid="suppliers-search-input"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar por código, razão social, CNPJ/CPF, cidade ou PIX..."
              className="w-full rounded-xl border border-[#D8E1EE] dark:border-[#1B3050] bg-[#F6F9FD] dark:bg-[#0A162B] pl-9 pr-3 py-2 text-xs text-[#0B1F40] dark:text-white placeholder:text-[#64748B] focus:border-[#0D9488]"
            />
          </div>

          <div className="md:col-span-3">
            <select
              aria-label="Filtrar por categoria"
              data-testid="suppliers-category-filter"
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value as SupplierCategory | 'todas')}
              className="w-full rounded-xl border border-[#D8E1EE] dark:border-[#1B3050] bg-[#F6F9FD] dark:bg-[#0A162B] px-3 py-2 text-xs font-semibold text-[#0B1F40] dark:text-white"
            >
              <option value="todas">Todas as categorias</option>
              {SUPPLIER_CATEGORIES.map((cat) => (
                <option key={cat.value} value={cat.value}>
                  {cat.label}
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-2">
            <select
              aria-label="Filtrar por situação"
              data-testid="suppliers-status-filter"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as SupplierStatus | 'todos')}
              className="w-full rounded-xl border border-[#D8E1EE] dark:border-[#1B3050] bg-[#F6F9FD] dark:bg-[#0A162B] px-3 py-2 text-xs font-semibold text-[#0B1F40] dark:text-white"
            >
              <option value="todos">Todas as situações</option>
              <option value="ativo">Ativo</option>
              <option value="homologacao">Em homologação</option>
              <option value="inativo">Inativo</option>
              <option value="bloqueado">Bloqueado</option>
            </select>
          </div>

          {isOffice && !activeClientId && (
            <div className="md:col-span-3">
              <select
                aria-label="Filtrar por empresa vinculada"
                data-testid="suppliers-company-filter"
                value={companyFilter}
                onChange={(e) => setCompanyFilter(e.target.value)}
                className="w-full rounded-xl border border-[#D8E1EE] dark:border-[#1B3050] bg-[#F6F9FD] dark:bg-[#0A162B] px-3 py-2 text-xs font-semibold text-[#0B1F40] dark:text-white"
              >
                <option value="">Todas as empresas ({state.c.length})</option>
                {state.c.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.codigo ? `${c.codigo} · ` : ''}
                    {c.nome}
                  </option>
                ))}
              </select>
            </div>
          )}

          {(!isOffice || Boolean(activeClientId)) && (
            <div className="md:col-span-2 text-right text-xs font-semibold text-[#4B5A73] dark:text-[#9DB2CE] font-mono-num">
              {visibleSuppliers.length} de {scopedSuppliers.length}
            </div>
          )}
        </div>
      </div>

      {/* Table */}
      <div className="rounded-2xl border border-[#D8E1EE] dark:border-[#1B3050] bg-white dark:bg-[#0D1B33] overflow-hidden shadow-[0_12px_28px_-20px_rgba(6,17,36,0.35)]">
        {visibleSuppliers.length === 0 ? (
          <div className="px-6 py-12 text-center space-y-2">
            <Truck className="mx-auto h-8 w-8 text-[#94A3B8]" />
            <div className="text-sm font-bold text-[#0B1F40] dark:text-white">
              Nenhum fornecedor encontrado
            </div>
            <p className="text-xs text-[#4B5A73] dark:text-[#9DB2CE] max-w-md mx-auto">
              {scopedSuppliers.length === 0
                ? 'Cadastre o primeiro fornecedor com CNPJ/CPF, contato, endereço, dados bancários, PIX e retenções fiscais.'
                : 'Ajuste os filtros de busca, categoria ou situação para localizar o fornecedor desejado.'}
            </p>
            {effectiveCanCreate && scopedSuppliers.length === 0 && (
              <div className="pt-2">
                <button
                  type="button"
                  onClick={openCreateModal}
                  className="inline-flex items-center gap-1.5 rounded-xl apex-btn-gold px-4 py-2 text-xs font-extrabold cursor-pointer"
                >
                  <Plus className="h-4 w-4" />
                  <span>Cadastrar primeiro fornecedor</span>
                </button>
              </div>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-[#F6F9FD] dark:bg-[#132440] border-b border-[#D8E1EE] dark:border-[#1B3050] text-left text-[11px] font-extrabold uppercase tracking-wider text-[#4B5A73] dark:text-[#9DB2CE]">
                  <th className="px-4 py-3">Fornecedor</th>
                  <th className="px-4 py-3">Documento &amp; Categoria</th>
                  <th className="px-4 py-3">Contato &amp; Pagamento</th>
                  <th className="px-4 py-3 text-right">Em Aberto</th>
                  <th className="px-4 py-3">Situação</th>
                  <th className="px-4 py-3 text-right">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E6ECF5] dark:divide-[#1B3050]">
                {visibleSuppliers.map((sup) => {
                  const statusMeta = SUPPLIER_STATUS_META[sup.status] || SUPPLIER_STATUS_META.ativo;
                  const payables = computeSupplierPayablesSummary(
                    sup,
                    state.l,
                    state.clientFinancialBills,
                  );
                  const retentions = getSupplierRetentionsList(sup);
                  const cityUf = sup.enderecoDetalhado?.cidade
                    ? `${sup.enderecoDetalhado.cidade}/${sup.enderecoDetalhado.uf || ''}`
                    : '';

                  return (
                    <tr
                      key={sup.id}
                      data-testid={`supplier-row-${sup.id}`}
                      className="hover:bg-[#F8FAFD] dark:hover:bg-[#12223C] transition-colors"
                    >
                      <td className="px-4 py-3 align-top">
                        <div className="flex items-baseline gap-2">
                          <span className="font-mono-num text-[11px] font-extrabold text-[#0F766E] dark:text-[#2DD4BF] whitespace-nowrap shrink-0">
                            {sup.codigo}
                          </span>
                          <button
                            type="button"
                            onClick={() => setViewingSupplier(sup)}
                            className="text-left font-bold text-[#0B1F40] dark:text-white hover:text-[#0F766E] dark:hover:text-[#2DD4BF] transition cursor-pointer"
                          >
                            {sup.razaoSocial}
                          </button>
                        </div>
                        <div className="mt-0.5 text-xs text-[#4B5A73] dark:text-[#9DB2CE]">
                          {[
                            sup.nomeFantasia && sup.nomeFantasia !== sup.razaoSocial
                              ? sup.nomeFantasia
                              : null,
                            cityUf || null,
                            isOffice && !effectiveCompanyScope
                              ? `Empresa: ${resolveCompanyLabel(sup.cli)}`
                              : null,
                            !isPortal && sup.visivelPortal !== false && sup.cli !== SELF_OFFICE_CLIENT_ID
                              ? 'Visível no Portal'
                              : null,
                          ]
                            .filter(Boolean)
                            .join(' · ') || 'Sem dados complementares'}
                        </div>
                      </td>

                      <td className="px-4 py-3 align-top">
                        <div className="font-mono-num text-xs font-semibold text-[#0B1F40] dark:text-[#E2E8F0]">
                          {sup.documento || 'Sem documento'}
                        </div>
                        <div className="mt-0.5 text-xs text-[#4B5A73] dark:text-[#9DB2CE]">
                          {[
                            sup.tipoPessoa === 'pf' ? 'PF' : 'PJ',
                            getSupplierCategoryShortLabel(sup.categoria),
                            retentions.length > 0 ? `Ret.: ${retentions.join(', ')}` : null,
                          ]
                            .filter(Boolean)
                            .join(' · ')}
                        </div>
                      </td>

                      <td className="px-4 py-3 align-top">
                        <div className="text-xs font-semibold text-[#0B1F40] dark:text-[#E2E8F0]">
                          {[sup.contatoNome, sup.telefone || sup.whatsapp]
                            .filter(Boolean)
                            .join(' · ') || sup.email || 'Sem contato'}
                        </div>
                        <div className="mt-0.5 text-xs text-[#4B5A73] dark:text-[#9DB2CE]">
                          {[
                            sup.dadosBancarios?.formaPagamentoPadrao || null,
                            sup.dadosBancarios?.prazoPadrao || null,
                            sup.dadosBancarios?.pixChave
                              ? `PIX: ${sup.dadosBancarios.pixChave}`
                              : null,
                          ]
                            .filter(Boolean)
                            .join(' · ') || 'Condição não definida'}
                        </div>
                      </td>

                      <td className="px-4 py-3 align-top text-right font-mono-num whitespace-nowrap">
                        <div className="text-xs font-extrabold text-[#0B1F40] dark:text-white">
                          {payables.openAmount > 0 ? brl(payables.openAmount) : 'R$ 0,00'}
                        </div>
                        <div className="mt-0.5 text-[11px] text-[#4B5A73] dark:text-[#9DB2CE]">
                          {payables.totalCount > 0
                            ? `${payables.openCount} ab. · ${payables.paidCount} pg.`
                            : 'Sem títulos'}
                        </div>
                      </td>

                      <td className="px-4 py-3 align-top whitespace-nowrap">
                        <StatusLabel
                          tone={statusMeta.tone}
                          label={statusMeta.label}
                          showCheck={sup.status === 'ativo'}
                        />
                      </td>

                      <td className="px-4 py-3 align-top text-right whitespace-nowrap">
                        <div className="inline-flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            title="Ver ficha completa"
                            data-testid={`supplier-view-${sup.id}`}
                            onClick={() => setViewingSupplier(sup)}
                            className="inline-flex items-center gap-1 rounded-lg border border-[#D8E1EE] dark:border-[#1B3050] px-2 py-1 text-xs font-bold text-[#0B1F40] dark:text-[#E2E8F0] hover:border-[#0D9488] cursor-pointer"
                          >
                            <Eye className="h-3.5 w-3.5" />
                            <span>Ficha</span>
                          </button>
                          <button
                            type="button"
                            title="Visualizar Ficha em PDF"
                            data-testid={`supplier-preview-pdf-${sup.id}`}
                            onClick={() => handlePreviewSupplierPdf(sup)}
                            className="inline-flex items-center gap-1 rounded-lg border border-[#D8E1EE] dark:border-[#1B3050] px-2 py-1 text-xs font-bold text-[#0F766E] dark:text-[#2DD4BF] hover:border-[#0D9488] cursor-pointer"
                          >
                            <FileText className="h-3.5 w-3.5" />
                            <span>PDF</span>
                          </button>
                          {effectiveCanEdit && (
                            <button
                              type="button"
                              title="Editar fornecedor"
                              data-testid={`supplier-edit-${sup.id}`}
                              onClick={() => openEditModal(sup)}
                              className="inline-flex items-center justify-center rounded-lg border border-[#D8E1EE] dark:border-[#1B3050] p-1.5 text-[#4B5A73] dark:text-[#9DB2CE] hover:text-[#0B1F40] dark:hover:text-white hover:border-[#0D9488] cursor-pointer"
                            >
                              <Edit3 className="h-3.5 w-3.5" />
                            </button>
                          )}
                          {effectiveCanDelete && (
                            <button
                              type="button"
                              title="Excluir fornecedor"
                              data-testid={`supplier-delete-${sup.id}`}
                              onClick={() => handleRequestDelete(sup)}
                              className="inline-flex items-center justify-center rounded-lg border border-[#D8E1EE] dark:border-[#1B3050] p-1.5 text-[#B03A2E] dark:text-[#F07B6E] hover:bg-[#FEF2F2] dark:hover:bg-[#3A1717]/40 cursor-pointer"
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

      {/* Create / Edit Complete Modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={
          editingSupplier
            ? `Editar Fornecedor · ${editingSupplier.codigo}`
            : `Novo Fornecedor · ${fCodigo}`
        }
        maxWidthClass="max-w-3xl"
      >
        <form onSubmit={handleSaveSupplier} className="space-y-4" data-testid="supplier-form-modal">
          {formErrors.length > 0 && (
            <div className="rounded-xl border border-[#B03A2E]/40 bg-[#FEF2F2] dark:bg-[#3A1717]/40 p-3 text-xs text-[#B03A2E] dark:text-[#FCA5A5] space-y-1">
              {formErrors.map((err, idx) => (
                <div key={idx} className="font-semibold">
                  {err}
                </div>
              ))}
            </div>
          )}

          {/* Section Tabs */}
          <div className="flex flex-wrap gap-1.5 border-b border-[#E0E4EC] dark:border-[#1B3050] pb-2.5">
            {(
              [
                ['identificacao', '1. Identificação & Fiscal', Building2],
                ['contato', '2. Contato & Endereço', MapPin],
                ['bancario', '3. Bancário, PIX & Condições', Landmark],
              ] as const
            ).map(([tabKey, label, Icon]) => {
              const active = formTab === tabKey;
              return (
                <button
                  key={tabKey}
                  type="button"
                  data-testid={`supplier-form-tab-${tabKey}`}
                  onClick={() => setFormTab(tabKey)}
                  className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-bold transition cursor-pointer whitespace-nowrap ${
                    active
                      ? 'bg-[#0B1F40] dark:bg-[#0D9488] text-white'
                      : 'bg-[#F4F6FA] dark:bg-[#0A1424] text-[#4B5A73] dark:text-[#B3BFD3] hover:text-[#0B1F40] dark:hover:text-white'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5 shrink-0" />
                  <span>{label}</span>
                </button>
              );
            })}
          </div>

          {/* Tab 1: Identificação & Fiscal */}
          {formTab === 'identificacao' && (
            <div className="space-y-3.5">
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                <label className="block text-xs font-bold">
                  Tipo de Pessoa
                  <select
                    data-testid="supplier-input-tipo"
                    value={fTipoPessoa}
                    onChange={(e) => {
                      const next = e.target.value as SupplierPersonType;
                      setFTipoPessoa(next);
                      setFPixTipo(next === 'pf' ? 'cpf' : 'cnpj');
                    }}
                    className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal"
                  >
                    <option value="pj">Pessoa Jurídica (PJ)</option>
                    <option value="pf">Pessoa Física (PF)</option>
                  </select>
                </label>

                <label className="block text-xs font-bold">
                  Código
                  <input
                    type="text"
                    value={fCodigo}
                    onChange={(e) => setFCodigo(e.target.value)}
                    placeholder="FOR-0001"
                    className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-mono-num font-bold"
                  />
                </label>

                <label className="block text-xs font-bold">
                  Categoria *
                  <select
                    data-testid="supplier-input-categoria"
                    value={fCategoria}
                    onChange={(e) => setFCategoria(e.target.value as SupplierCategory)}
                    className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal"
                  >
                    {SUPPLIER_CATEGORIES.map((cat) => (
                      <option key={cat.value} value={cat.value}>
                        {cat.label}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="block text-xs font-bold">
                  Situação
                  <select
                    data-testid="supplier-input-status"
                    value={fStatus}
                    onChange={(e) => setFStatus(e.target.value as SupplierStatus)}
                    className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal"
                  >
                    <option value="ativo">Ativo</option>
                    <option value="homologacao">Em homologação</option>
                    <option value="inativo">Inativo</option>
                    <option value="bloqueado">Bloqueado</option>
                  </select>
                </label>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="block text-xs font-bold">
                  {fTipoPessoa === 'pf' ? 'Nome Completo *' : 'Razão Social *'}
                  <input
                    type="text"
                    required
                    data-testid="supplier-input-razao"
                    value={fRazaoSocial}
                    onChange={(e) => setFRazaoSocial(e.target.value)}
                    placeholder={
                      fTipoPessoa === 'pf'
                        ? 'Ex.: José da Silva Prestação de Serviços'
                        : 'Ex.: Distribuidora Norte Ltda'
                    }
                    className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal"
                  />
                </label>

                <label className="block text-xs font-bold">
                  Nome Fantasia / Apelido Comercial
                  <input
                    type="text"
                    data-testid="supplier-input-fantasia"
                    value={fNomeFantasia}
                    onChange={(e) => setFNomeFantasia(e.target.value)}
                    placeholder="Ex.: Norte Suprimentos"
                    className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal"
                  />
                </label>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <TypedDocumentInput
                  compact
                  label={fTipoPessoa === 'pf' ? 'CPF' : 'CNPJ'}
                  docType={fTipoPessoa === 'pf' ? 'cpf' : 'cnpj'}
                  onDocTypeChange={(next) => {
                    if (next === 'cpf') setFTipoPessoa('pf');
                    if (next === 'cnpj') setFTipoPessoa('pj');
                  }}
                  allowedTypes={['cnpj', 'cpf']}
                  value={fDocumento}
                  onChange={setFDocumento}
                />

                <label className="block text-xs font-bold">
                  Inscrição Estadual (IE)
                  <input
                    type="text"
                    value={fIe}
                    onChange={(e) => setFIe(e.target.value)}
                    placeholder="Isento ou número IE"
                    className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-mono-num font-normal"
                  />
                </label>

                <label className="block text-xs font-bold">
                  Inscrição Municipal (IM)
                  <input
                    type="text"
                    value={fIm}
                    onChange={(e) => setFIm(e.target.value)}
                    placeholder="Opcional"
                    className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-mono-num font-normal"
                  />
                </label>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="block text-xs font-bold">
                  Regime Tributário
                  <select
                    value={fRegime}
                    onChange={(e) =>
                      setFRegime(
                        e.target.value as NonNullable<
                          NonNullable<Supplier['dadosFiscais']>['regimeTributario']
                        >,
                      )
                    }
                    className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal"
                  >
                    <option value="">Não informado</option>
                    {SUPPLIER_TAX_REGIMES.map((r) => (
                      <option key={r.value} value={r.value}>
                        {r.label}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="block text-xs font-bold">
                  CNAE Principal / Ramo de Atividade
                  <input
                    type="text"
                    value={fCnae}
                    onChange={(e) => setFCnae(e.target.value)}
                    placeholder="Ex.: 46.91-5-00 — Comércio atacadista"
                    className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal"
                  />
                </label>
              </div>

              {/* Retenções & Classificação Contábil */}
              <div className="rounded-xl border border-[#DCE5F2] dark:border-[#1B3050] bg-[#FAFBFD] dark:bg-[#0A1424]/70 p-3 space-y-2.5">
                <div className="text-[11px] font-extrabold uppercase tracking-wider text-[#4A5E7A] dark:text-[#9DB2CE]">
                  Retenções Fiscais Usuais &amp; Classificação Contábil
                </div>
                <div className="flex flex-wrap gap-4 text-xs font-semibold">
                  <label className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={fRetIss}
                      onChange={(e) => setFRetIss(e.target.checked)}
                    />
                    <span>Retenção de ISS</span>
                  </label>
                  <label className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={fRetIrrf}
                      onChange={(e) => setFRetIrrf(e.target.checked)}
                    />
                    <span>Retenção de IRRF</span>
                  </label>
                  <label className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={fRetCsrf}
                      onChange={(e) => setFRetCsrf(e.target.checked)}
                    />
                    <span>CSRF (PIS/COFINS/CSLL)</span>
                  </label>
                  <label className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={fRetInss}
                      onChange={(e) => setFRetInss(e.target.checked)}
                    />
                    <span>Retenção de INSS</span>
                  </label>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <label className="block text-xs font-bold">
                    Conta Contábil Sugerida
                    <input
                      type="text"
                      value={fContaContabil}
                      onChange={(e) => setFContaContabil(e.target.value)}
                      placeholder="Ex.: 5.2.01.04 — Softwares e Sistemas"
                      className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#0D1B33] px-3 py-1.5 text-xs font-normal"
                    />
                  </label>
                  <label className="block text-xs font-bold">
                    Centro de Custo Padrão
                    <input
                      type="text"
                      value={fCentroCusto}
                      onChange={(e) => setFCentroCusto(e.target.value)}
                      placeholder="Ex.: Operacional / Administrativo / TI"
                      className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#0D1B33] px-3 py-1.5 text-xs font-normal"
                    />
                  </label>
                </div>
              </div>

              {/* Vínculo de Empresa (apenas no Escritório / Área do Cliente) */}
              {!isPortal && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-end rounded-xl border border-[#DCE5F2] dark:border-[#1B3050] bg-[#FAFBFD] dark:bg-[#0A1424]/70 p-3">
                  {isOffice ? (
                    <label className="block text-xs font-bold">
                      Empresa Vinculada
                      <select
                        data-testid="supplier-input-company"
                        value={fCli}
                        onChange={(e) => setFCli(e.target.value)}
                        className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#0D1B33] px-3 py-2 text-xs font-normal"
                      >
                        {state.c.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.codigo ? `${c.codigo} · ` : ''}
                            {c.nome}
                          </option>
                        ))}
                      </select>
                    </label>
                  ) : (
                    <div className="text-xs">
                      <div className="font-bold text-[#4B5A73] dark:text-[#9DB2CE]">
                        Empresa Vinculada
                      </div>
                      <div className="mt-1 font-extrabold text-[#0B1F40] dark:text-white">
                        {resolveCompanyLabel(scopeClientId)}
                      </div>
                    </div>
                  )}

                  <label className="inline-flex items-center gap-2 text-xs font-semibold text-[#0B1F40] dark:text-[#E2E8F0] cursor-pointer pb-1">
                    <input
                      type="checkbox"
                      checked={fVisivelPortal}
                      onChange={(e) => setFVisivelPortal(e.target.checked)}
                    />
                    <span>Disponibilizar este fornecedor no Portal do Cliente</span>
                  </label>
                </div>
              )}
            </div>
          )}

          {/* Tab 2: Contato & Endereço */}
          {formTab === 'contato' && (
            <div className="space-y-3.5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="block text-xs font-bold">
                  Contato Principal / Responsável
                  <input
                    type="text"
                    data-testid="supplier-input-contato"
                    value={fContatoNome}
                    onChange={(e) => setFContatoNome(e.target.value)}
                    placeholder="Ex.: Carlos Mendes"
                    className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal"
                  />
                </label>
                <label className="block text-xs font-bold">
                  Cargo / Setor
                  <input
                    type="text"
                    value={fContatoCargo}
                    onChange={(e) => setFContatoCargo(e.target.value)}
                    placeholder="Ex.: Gerente Comercial / Financeiro"
                    className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal"
                  />
                </label>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <TypedPhoneInput
                  compact
                  label="Telefone Comercial"
                  phoneKind={fTelKind}
                  onPhoneKindChange={setFTelKind}
                  value={fTelefone}
                  onChange={setFTelefone}
                />
                <TypedPhoneInput
                  compact
                  label="WhatsApp"
                  phoneKind={fWhatsKind}
                  onPhoneKindChange={setFWhatsKind}
                  value={fWhatsapp}
                  onChange={setFWhatsapp}
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <label className="block text-xs font-bold">
                  E-mail Principal
                  <input
                    type="email"
                    data-testid="supplier-input-email"
                    value={fEmail}
                    onChange={(e) => setFEmail(e.target.value)}
                    placeholder="comercial@fornecedor.com.br"
                    className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal"
                  />
                </label>
                <label className="block text-xs font-bold">
                  E-mail Financeiro / Cobrança
                  <input
                    type="email"
                    value={fEmailFin}
                    onChange={(e) => setFEmailFin(e.target.value)}
                    placeholder="financeiro@fornecedor.com.br"
                    className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal"
                  />
                </label>
                <label className="block text-xs font-bold">
                  Site / Portal
                  <input
                    type="text"
                    value={fSite}
                    onChange={(e) => setFSite(e.target.value)}
                    placeholder="https://fornecedor.com.br"
                    className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal"
                  />
                </label>
              </div>

              <AddressFields
                value={fAddr}
                onChange={setFAddr}
                compact
                showSummaryPreview
                title="Endereço completo do fornecedor (busca automática por CEP)"
              />
            </div>
          )}

          {/* Tab 3: Bancário, PIX & Condições */}
          {formTab === 'bancario' && (
            <div className="space-y-3.5">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <label className="block text-xs font-bold">
                  Tipo de Chave PIX
                  <select
                    value={fPixTipo}
                    onChange={(e) => setFPixTipo(e.target.value as PixKeyType)}
                    className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal"
                  >
                    {PIX_KEY_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="block text-xs font-bold sm:col-span-2">
                  Chave PIX do Fornecedor
                  <input
                    type="text"
                    data-testid="supplier-input-pix"
                    value={fPixChave}
                    onChange={(e) => setFPixChave(e.target.value)}
                    placeholder="CNPJ, CPF, e-mail, celular ou chave aleatória"
                    className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-mono-num font-normal"
                  />
                </label>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                <label className="block text-xs font-bold sm:col-span-2">
                  Banco (Nome / Código)
                  <input
                    type="text"
                    value={fBanco}
                    onChange={(e) => setFBanco(e.target.value)}
                    placeholder="Ex.: Banco do Brasil (001), Itaú (341)"
                    className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal"
                  />
                </label>
                <label className="block text-xs font-bold">
                  Agência
                  <input
                    type="text"
                    value={fAgencia}
                    onChange={(e) => setFAgencia(e.target.value)}
                    placeholder="0001"
                    className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-mono-num font-normal"
                  />
                </label>
                <label className="block text-xs font-bold">
                  Conta
                  <input
                    type="text"
                    value={fConta}
                    onChange={(e) => setFConta(e.target.value)}
                    placeholder="12345-6"
                    className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-mono-num font-normal"
                  />
                </label>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="block text-xs font-bold">
                  Tipo de Conta
                  <select
                    value={fTipoConta}
                    onChange={(e) => setFTipoConta(e.target.value as SupplierAccountType)}
                    className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal"
                  >
                    {SUPPLIER_ACCOUNT_TYPES.map((t) => (
                      <option key={t.value} value={t.value}>
                        {t.label}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="block text-xs font-bold">
                  Titular da Conta Bancária
                  <input
                    type="text"
                    value={fTitular}
                    onChange={(e) => setFTitular(e.target.value)}
                    placeholder="Se diferente da Razão Social"
                    className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal"
                  />
                </label>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                <label className="block text-xs font-bold">
                  Forma de Pgto Padrão
                  <select
                    value={fFormaPgto}
                    onChange={(e) => setFFormaPgto(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal"
                  >
                    {PAYMENT_METHODS.map((pm) => (
                      <option key={pm} value={pm}>
                        {pm}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="block text-xs font-bold">
                  Prazo Padrão
                  <select
                    value={fPrazo}
                    onChange={(e) => setFPrazo(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal"
                  >
                    {SUPPLIER_PAYMENT_TERMS.map((term) => (
                      <option key={term} value={term}>
                        {term}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="block text-xs font-bold">
                  Dia Venc. Padrão
                  <input
                    type="number"
                    min="1"
                    max="31"
                    value={fDiaVenc}
                    onChange={(e) => setFDiaVenc(e.target.value)}
                    placeholder="Ex.: 10"
                    className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-mono-num font-normal"
                  />
                </label>
                <label className="block text-xs font-bold">
                  Limite de Crédito (R$)
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={fLimiteCredito}
                    onChange={(e) => setFLimiteCredito(e.target.value)}
                    placeholder="Opcional"
                    className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-mono-num font-normal"
                  />
                </label>
              </div>

              <label className="block text-xs font-bold">
                Condições Comerciais / Acordos
                <textarea
                  rows={2}
                  value={fCondicoes}
                  onChange={(e) => setFCondicoes(e.target.value)}
                  placeholder="Ex.: Desconto de 5% à vista, frete CIF acima de R$ 1.000, prazo de entrega 48h..."
                  className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal"
                />
              </label>

              <label className="block text-xs font-bold">
                Observações / Notas
                <textarea
                  rows={2}
                  value={fObs}
                  onChange={(e) => setFObs(e.target.value)}
                  placeholder="Informações adicionais de homologação, SLA ou histórico de relacionamento..."
                  className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal"
                />
              </label>
            </div>
          )}

          {/* Footer Actions */}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-[#E0E4EC] dark:border-[#1B3050]">
            <div className="flex items-center gap-1.5">
              {formTab !== 'identificacao' && (
                <button
                  type="button"
                  onClick={() =>
                    setFormTab(formTab === 'bancario' ? 'contato' : 'identificacao')
                  }
                  className="rounded-xl border border-[#D8E1EE] dark:border-[#1B3050] px-3 py-2 text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3] cursor-pointer"
                >
                  Seção anterior
                </button>
              )}
              {formTab !== 'bancario' && (
                <button
                  type="button"
                  onClick={() =>
                    setFormTab(formTab === 'identificacao' ? 'contato' : 'bancario')
                  }
                  className="rounded-xl border border-[#D8E1EE] dark:border-[#1B3050] px-3 py-2 text-xs font-bold text-[#0F766E] dark:text-[#2DD4BF] cursor-pointer"
                >
                  Próxima seção
                </button>
              )}
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="rounded-xl border border-[#D8E1EE] dark:border-[#1B3050] px-4 py-2 text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3] cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                data-testid="supplier-save-btn"
                className="rounded-xl apex-btn-gold px-5 py-2 text-xs font-extrabold cursor-pointer"
              >
                {editingSupplier ? 'Salvar alterações' : 'Cadastrar fornecedor'}
              </button>
            </div>
          </div>
        </form>
      </Modal>

      {/* Complete Supplier Ficha Modal */}
      <Modal
        open={Boolean(viewingSupplier)}
        onClose={() => setViewingSupplier(null)}
        title={
          viewingSupplier
            ? `${viewingSupplier.codigo} · ${viewingSupplier.razaoSocial}`
            : 'Ficha do Fornecedor'
        }
        maxWidthClass="max-w-3xl"
      >
        {viewingSupplier && (
          <div className="space-y-4 text-xs">
            {/* Top action strip */}
            <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#E0E4EC] dark:border-[#1B3050]">
              <div className="flex flex-wrap items-center gap-2 text-[#4B5A73] dark:text-[#9DB2CE]">
                <StatusLabel
                  tone={SUPPLIER_STATUS_META[viewingSupplier.status].tone}
                  label={SUPPLIER_STATUS_META[viewingSupplier.status].label}
                  showCheck={viewingSupplier.status === 'ativo'}
                />
                <span>·</span>
                <span className="font-semibold text-[#0B1F40] dark:text-white">
                  {getSupplierCategoryLabel(viewingSupplier.categoria)}
                </span>
                <span>·</span>
                <span>Empresa: {resolveCompanyLabel(viewingSupplier.cli)}</span>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => handlePreviewSupplierPdf(viewingSupplier)}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-[#0D9488]/40 bg-[#F0FDFA] dark:bg-[#0D9488]/15 px-3 py-1.5 font-bold text-[#0F766E] dark:text-[#2DD4BF] cursor-pointer"
                >
                  <FileText className="h-3.5 w-3.5" />
                  <span>Visualizar PDF</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleDownloadSupplierPdf(viewingSupplier)}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-[#D8E1EE] dark:border-[#1B3050] px-3 py-1.5 font-bold text-[#0B1F40] dark:text-white cursor-pointer"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>Baixar PDF</span>
                </button>
                {effectiveCanEdit && (
                  <button
                    type="button"
                    onClick={() => {
                      const target = viewingSupplier;
                      setViewingSupplier(null);
                      openEditModal(target);
                    }}
                    className="inline-flex items-center gap-1.5 rounded-xl apex-btn-gold px-3 py-1.5 font-extrabold cursor-pointer"
                  >
                    <Edit3 className="h-3.5 w-3.5" />
                    <span>Editar</span>
                  </button>
                )}
              </div>
            </div>

            {/* Payables Summary */}
            {viewingPayables && (
              <div className="grid grid-cols-3 gap-2.5">
                <div className="rounded-xl border border-[#D8E1EE] dark:border-[#1B3050] bg-[#F6F9FD] dark:bg-[#0A162B] p-3">
                  <div className="text-[11px] font-bold text-[#4B5A73] dark:text-[#9DB2CE]">
                    Em aberto (Contas a Pagar)
                  </div>
                  <div className="mt-1 font-mono-num text-sm font-extrabold text-[#B86E00] dark:text-[#E8A33D]">
                    {brl(viewingPayables.openAmount)}
                  </div>
                  <div className="text-[11px] text-[#64748B]">
                    {viewingPayables.openCount} título(s)
                  </div>
                </div>
                <div className="rounded-xl border border-[#D8E1EE] dark:border-[#1B3050] bg-[#F6F9FD] dark:bg-[#0A162B] p-3">
                  <div className="text-[11px] font-bold text-[#4B5A73] dark:text-[#9DB2CE]">
                    Liquidados
                  </div>
                  <div className="mt-1 font-mono-num text-sm font-extrabold text-[#0E7A4F] dark:text-[#4CC38A]">
                    {brl(viewingPayables.paidAmount)}
                  </div>
                  <div className="text-[11px] text-[#64748B]">
                    {viewingPayables.paidCount} título(s)
                  </div>
                </div>
                <div className="rounded-xl border border-[#D8E1EE] dark:border-[#1B3050] bg-[#F6F9FD] dark:bg-[#0A162B] p-3">
                  <div className="text-[11px] font-bold text-[#4B5A73] dark:text-[#9DB2CE]">
                    Volume Total
                  </div>
                  <div className="mt-1 font-mono-num text-sm font-extrabold text-[#0B1F40] dark:text-white">
                    {brl(viewingPayables.totalAmount)}
                  </div>
                  <div className="text-[11px] text-[#64748B]">
                    {viewingPayables.totalCount} lançamento(s)
                  </div>
                </div>
              </div>
            )}

            {/* Identification & Tax */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div className="rounded-xl border border-[#D8E1EE] dark:border-[#1B3050] p-3.5 space-y-2">
                <div className="flex items-center gap-1.5 font-extrabold uppercase tracking-wider text-[11px] text-[#0F766E] dark:text-[#2DD4BF]">
                  <Building2 className="h-3.5 w-3.5" />
                  <span>Identificação &amp; Fiscal</span>
                </div>
                <div className="space-y-1 text-[#0B1F40] dark:text-[#E2E8F0]">
                  <div>
                    <span className="text-[#64748B]">Nome Fantasia:</span>{' '}
                    <span className="font-semibold">{viewingSupplier.nomeFantasia || '—'}</span>
                  </div>
                  <div>
                    <span className="text-[#64748B]">
                      {viewingSupplier.tipoPessoa === 'pf' ? 'CPF:' : 'CNPJ:'}
                    </span>{' '}
                    <span className="font-mono-num font-semibold">
                      {viewingSupplier.documento || 'Não informado'}
                    </span>
                  </div>
                  <div>
                    <span className="text-[#64748B]">IE / IM:</span>{' '}
                    <span className="font-mono-num">
                      {[
                        viewingSupplier.dadosFiscais?.inscricaoEstadual,
                        viewingSupplier.dadosFiscais?.inscricaoMunicipal,
                      ]
                        .filter(Boolean)
                        .join(' · ') || '—'}
                    </span>
                  </div>
                  <div>
                    <span className="text-[#64748B]">Regime:</span>{' '}
                    <span>
                      {getSupplierRegimeLabel(viewingSupplier.dadosFiscais?.regimeTributario)}
                    </span>
                  </div>
                  {viewingSupplier.dadosFiscais?.cnaePrincipal && (
                    <div>
                      <span className="text-[#64748B]">CNAE:</span>{' '}
                      <span>{viewingSupplier.dadosFiscais.cnaePrincipal}</span>
                    </div>
                  )}
                  <div>
                    <span className="text-[#64748B]">Retenções:</span>{' '}
                    <span className="font-semibold">
                      {getSupplierRetentionsList(viewingSupplier).join(', ') || 'Sem retenção padrão'}
                    </span>
                  </div>
                  {(viewingSupplier.dadosFiscais?.contaContabilSugerida ||
                    viewingSupplier.dadosFiscais?.centroCustoPadrao) && (
                    <div>
                      <span className="text-[#64748B]">Contábil / C. Custo:</span>{' '}
                      <span>
                        {[
                          viewingSupplier.dadosFiscais?.contaContabilSugerida,
                          viewingSupplier.dadosFiscais?.centroCustoPadrao,
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </span>
                    </div>
                  )}
                </div>
              </div>

              {/* Contacts & Address */}
              <div className="rounded-xl border border-[#D8E1EE] dark:border-[#1B3050] p-3.5 space-y-2">
                <div className="flex items-center gap-1.5 font-extrabold uppercase tracking-wider text-[11px] text-[#0F766E] dark:text-[#2DD4BF]">
                  <UserCheck className="h-3.5 w-3.5" />
                  <span>Contato &amp; Endereço</span>
                </div>
                <div className="space-y-1 text-[#0B1F40] dark:text-[#E2E8F0]">
                  <div>
                    <span className="text-[#64748B]">Responsável:</span>{' '}
                    <span className="font-semibold">
                      {[viewingSupplier.contatoNome, viewingSupplier.contatoCargo]
                        .filter(Boolean)
                        .join(' · ') || '—'}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <Phone className="h-3 w-3 text-[#64748B]" />
                    <span>
                      {[viewingSupplier.telefone, viewingSupplier.whatsapp]
                        .filter(Boolean)
                        .join(' · ') || '—'}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <Mail className="h-3 w-3 text-[#64748B]" />
                    <span>
                      {[viewingSupplier.email, viewingSupplier.emailFinanceiro]
                        .filter(Boolean)
                        .join(' · ') || '—'}
                    </span>
                  </div>
                  {viewingSupplier.site && (
                    <div className="flex items-center gap-1.5">
                      <Globe className="h-3 w-3 text-[#64748B]" />
                      <span>{viewingSupplier.site}</span>
                    </div>
                  )}
                  <div className="flex items-start gap-1.5 pt-1">
                    <MapPin className="h-3 w-3 text-[#64748B] mt-0.5 shrink-0" />
                    <span>{viewingSupplier.endereco || 'Endereço não informado'}</span>
                  </div>
                </div>
              </div>
            </div>

            {/* Banking & Commercial Terms */}
            <div className="rounded-xl border border-[#D8E1EE] dark:border-[#1B3050] p-3.5 space-y-2">
              <div className="flex items-center gap-1.5 font-extrabold uppercase tracking-wider text-[11px] text-[#0F766E] dark:text-[#2DD4BF]">
                <CreditCard className="h-3.5 w-3.5" />
                <span>Dados Bancários, PIX &amp; Condições Comerciais</span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-[#0B1F40] dark:text-[#E2E8F0]">
                <div>
                  <div className="text-[#64748B]">Chave PIX</div>
                  <div className="font-mono-num font-bold">
                    {viewingSupplier.dadosBancarios?.pixChave
                      ? `${viewingSupplier.dadosBancarios.pixTipo ? `[${viewingSupplier.dadosBancarios.pixTipo.toUpperCase()}] ` : ''}${viewingSupplier.dadosBancarios.pixChave}`
                      : 'Não informada'}
                  </div>
                </div>
                <div>
                  <div className="text-[#64748B]">Banco / Agência / Conta</div>
                  <div className="font-mono-num font-semibold">
                    {[
                      viewingSupplier.dadosBancarios?.banco,
                      viewingSupplier.dadosBancarios?.agencia
                        ? `Ag. ${viewingSupplier.dadosBancarios.agencia}`
                        : null,
                      viewingSupplier.dadosBancarios?.conta
                        ? `Cc. ${viewingSupplier.dadosBancarios.conta}`
                        : null,
                    ]
                      .filter(Boolean)
                      .join(' · ') || '—'}
                  </div>
                </div>
                <div>
                  <div className="text-[#64748B]">Pagamento &amp; Prazo</div>
                  <div className="font-semibold">
                    {[
                      viewingSupplier.dadosBancarios?.formaPagamentoPadrao,
                      viewingSupplier.dadosBancarios?.prazoPadrao,
                      viewingSupplier.dadosBancarios?.limiteCredito
                        ? `Limite ${brl(viewingSupplier.dadosBancarios.limiteCredito)}`
                        : null,
                    ]
                      .filter(Boolean)
                      .join(' · ') || '—'}
                  </div>
                </div>
              </div>
              {viewingSupplier.condicoesComerciais && (
                <div className="pt-1.5 border-t border-[#E6ECF5] dark:border-[#1B3050] text-[#4B5A73] dark:text-[#B3BFD3]">
                  <span className="font-bold text-[#0B1F40] dark:text-white">Condições: </span>
                  {viewingSupplier.condicoesComerciais}
                </div>
              )}
              {viewingSupplier.observacoes && (
                <div className="text-[#4B5A73] dark:text-[#B3BFD3]">
                  <span className="font-bold text-[#0B1F40] dark:text-white">Observações: </span>
                  {viewingSupplier.observacoes}
                </div>
              )}
            </div>

            <div className="flex items-center justify-between text-[11px] text-[#64748B]">
              <span>
                Cadastrado em {formatDate(viewingSupplier.criadoEm)}
                {viewingSupplier.criadoPor ? ` por ${viewingSupplier.criadoPor}` : ''}
              </span>
              {viewingSupplier.atualizadoEm && (
                <span>Última atualização: {formatDate(viewingSupplier.atualizadoEm)}</span>
              )}
            </div>
          </div>
        )}
      </Modal>

      <UnifiedReportModal
        open={reportModalOpen}
        state={state}
        reportKey="cad_fornecedores"
        context={supplierReportContext}
        targetClientId={scopeClientId || activeClientId || undefined}
        allowCompanySwitch={!scopeClientId}
        actorName={actorName}
        onClose={() => setReportModalOpen(false)}
        onUpdateState={readOnly ? undefined : onUpdateState}
        onPreviewFile={onPreviewFile}
        onNotify={onNotify}
      />
    </div>
  );
}
