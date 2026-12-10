import { FormEvent, useEffect, useMemo, useState } from 'react';
import {
  Building2,
  Download,
  Edit3,
  Eye,
  FileText,
  Mail,
  MapPin,
  Phone,
  Search,
  Trash2,
  UserPlus,
  Users,
} from 'lucide-react';
import {
  AppState,
  Client,
  CompanyCustomer,
  CompanyCustomerCategory,
  CompanyCustomerPersonType,
  CompanyCustomerStatus,
  StructuredAddress,
} from '../types/apex';
import {
  createEmptyAddress,
  formatStructuredAddress,
  hasStructuredAddressData,
  normalizeStructuredAddress,
  resolveAddressForEdit,
} from '../utils/address';
import { detectPhoneKind } from '../utils/brDocuments';
import { generateNextClientCode } from '../utils/entityCodes';
import { DEFAULT_PERMISSIONS, PAYMENT_METHODS } from '../utils/finance';
import { brl, formatDate, todayIso, uid } from '../utils/format';
import { isSelfOfficeClient } from '../utils/selfOfficeClient';
import { triggerDownload } from '../utils/storage';
import {
  COMPANY_CUSTOMER_CATEGORIES,
  COMPANY_CUSTOMER_PAYMENT_TERMS,
  COMPANY_CUSTOMER_STATUS_META,
  buildCompanyCustomersCsv,
  buildCompanyCustomersKpis,
  filterCompanyCustomers,
  getCompanyCustomerCategoryLabel,
  getCompanyCustomerCategoryShortLabel,
  normalizeCompanyCustomerRecord,
  resolveCompanyCustomersForCompany,
  validateCompanyCustomerInput,
} from '../utils/companyCustomers';
import { AddressFields } from './AddressFields';
import { useConfirmAction } from './ConfirmDialogContext';
import { PreviewTarget } from './FilePreviewModal';
import { TypedDocumentInput, TypedPhoneInput } from './MaskedInputs';
import { Modal } from './Modal';
import { KpiCard, StatusLabel } from './StatusBadge';
import { UnifiedReportModal } from './UnifiedReportModal';

export type CompanyCustomersWorkspaceMode = 'client_area' | 'portal';

interface CompanyCustomersWorkspaceProps {
  state: AppState;
  client: Client;
  mode: CompanyCustomersWorkspaceMode;
  actorName?: string;
  canCreate?: boolean;
  canEdit?: boolean;
  canDelete?: boolean;
  readOnly?: boolean;
  portalFeatureEnabled?: boolean;
  onTogglePortalFeature?: (enabled: boolean) => void;
  autoOpenCreateSignal?: number;
  onUpdateState: (updater: (prev: AppState) => AppState, auditAction?: string) => void;
  onPreviewFile?: (target: PreviewTarget) => void;
  onNotify: (msg: string, isOk?: boolean) => void;
}

type FormTab = 'identificacao' | 'contato' | 'comercial';

export function CompanyCustomersWorkspace({
  state,
  client,
  mode,
  actorName = 'Usuário',
  canCreate = true,
  canEdit = true,
  canDelete = true,
  readOnly = false,
  portalFeatureEnabled,
  onTogglePortalFeature,
  autoOpenCreateSignal,
  onUpdateState,
  onPreviewFile,
  onNotify,
}: CompanyCustomersWorkspaceProps) {
  const { confirmDelete } = useConfirmAction();
  const isApexSelfOffice = isSelfOfficeClient(client);
  const isClientArea = mode === 'client_area';
  const effectiveCanCreate = canCreate && !readOnly;
  const effectiveCanEdit = canEdit && !readOnly;
  const effectiveCanDelete = canDelete && !readOnly;

  // Filters
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<CompanyCustomerStatus | 'todos'>('todos');
  const [personFilter, setPersonFilter] = useState<CompanyCustomerPersonType | 'todos'>('todos');
  const [categoryFilter, setCategoryFilter] = useState<CompanyCustomerCategory | 'todas'>('todas');

  // Modals
  const [formOpen, setFormOpen] = useState(false);
  const [formTab, setFormTab] = useState<FormTab>('identificacao');
  const [editingCustomer, setEditingCustomer] = useState<CompanyCustomer | null>(null);
  const [viewingCustomer, setViewingCustomer] = useState<CompanyCustomer | null>(null);
  const [formErrors, setFormErrors] = useState<string[]>([]);
  const [reportModalOpen, setReportModalOpen] = useState(false);

  // Form fields
  const [fTipoPessoa, setFTipoPessoa] = useState<CompanyCustomerPersonType>('pj');
  const [fNome, setFNome] = useState('');
  const [fNomeFantasia, setFNomeFantasia] = useState('');
  const [fDocumento, setFDocumento] = useState('');
  const [fIe, setFIe] = useState('');
  const [fIm, setFIm] = useState('');
  const [fCategoria, setFCategoria] = useState<CompanyCustomerCategory>('comercio');
  const [fStatus, setFStatus] = useState<CompanyCustomerStatus>('ativo');
  const [fContatoNome, setFContatoNome] = useState('');
  const [fTelefone, setFTelefone] = useState('');
  const [fTelKind, setFTelKind] = useState<'celular' | 'fixo'>('celular');
  const [fWhatsapp, setFWhatsapp] = useState('');
  const [fWhatsKind, setFWhatsKind] = useState<'celular' | 'fixo'>('celular');
  const [fEmail, setFEmail] = useState('');
  const [fAddr, setFAddr] = useState<StructuredAddress>(createEmptyAddress());
  const [fCondicaoPgto, setFCondicaoPgto] = useState('À vista');
  const [fFormaPgto, setFFormaPgto] = useState('Pix');
  const [fLimiteCredito, setFLimiteCredito] = useState('');
  const [fObservacoes, setFObservacoes] = useState('');
  const [fSyncOfficePortfolio, setFSyncOfficePortfolio] = useState(false);

  const resolvedCustomers = useMemo(
    () => resolveCompanyCustomersForCompany(state, client.id),
    [state, client.id],
  );

  const filteredCustomers = useMemo(
    () =>
      filterCompanyCustomers(resolvedCustomers, {
        search,
        status: statusFilter,
        tipoPessoa: personFilter,
        categoria: categoryFilter,
      }),
    [resolvedCustomers, search, statusFilter, personFilter, categoryFilter],
  );

  const kpis = useMemo(
    () =>
      buildCompanyCustomersKpis(
        resolvedCustomers,
        (state.clientFinancialBills || []).filter((b) => b.cli === client.id),
        isApexSelfOffice ? state.l || [] : [],
      ),
    [resolvedCustomers, state.clientFinancialBills, state.l, client.id, isApexSelfOffice],
  );

  const resetForm = () => {
    setFormTab('identificacao');
    setFormErrors([]);
    setEditingCustomer(null);
    setFTipoPessoa('pj');
    setFNome('');
    setFNomeFantasia('');
    setFDocumento('');
    setFIe('');
    setFIm('');
    setFCategoria('comercio');
    setFStatus('ativo');
    setFContatoNome('');
    setFTelefone('');
    setFTelKind('celular');
    setFWhatsapp('');
    setFWhatsKind('celular');
    setFEmail('');
    setFAddr(createEmptyAddress());
    setFCondicaoPgto('À vista');
    setFFormaPgto('Pix');
    setFLimiteCredito('');
    setFObservacoes('');
    setFSyncOfficePortfolio(false);
  };

  const openCreateModal = () => {
    if (!effectiveCanCreate) return;
    resetForm();
    setFormOpen(true);
  };

  const openEditModal = (customer: CompanyCustomer) => {
    if (!effectiveCanEdit) return;
    setFormTab('identificacao');
    setFormErrors([]);
    setEditingCustomer(customer);
    setFTipoPessoa(customer.tipoPessoa || 'pj');
    setFNome(customer.nome || '');
    setFNomeFantasia(customer.nomeFantasia || '');
    setFDocumento(customer.documento || '');
    setFIe(customer.inscricaoEstadual || '');
    setFIm(customer.inscricaoMunicipal || '');
    setFCategoria(customer.categoria || 'comercio');
    setFStatus(customer.status || 'ativo');
    setFContatoNome(customer.contatoNome || '');
    setFTelefone(customer.telefone || '');
    setFTelKind(detectPhoneKind(customer.telefone || ''));
    setFWhatsapp(customer.whatsapp || '');
    setFWhatsKind(detectPhoneKind(customer.whatsapp || ''));
    setFEmail(customer.email || '');
    setFAddr(resolveAddressForEdit(customer.enderecoDetalhado, customer.endereco));
    setFCondicaoPgto(customer.condicaoPagamento || 'À vista');
    setFFormaPgto(customer.formaPagamentoPreferencial || 'Pix');
    setFLimiteCredito(
      typeof customer.limiteCredito === 'number' && customer.limiteCredito > 0
        ? String(customer.limiteCredito)
        : '',
    );
    setFObservacoes(customer.observacoes || '');
    setFSyncOfficePortfolio(Boolean(customer.linkedOfficeClientId));
    setFormOpen(true);
  };

  useEffect(() => {
    if (autoOpenCreateSignal && autoOpenCreateSignal > 0 && effectiveCanCreate) {
      resetForm();
      setFormOpen(true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoOpenCreateSignal]);

  const handleSave = (e: FormEvent) => {
    e.preventDefault();
    const cleanedAddr = normalizeStructuredAddress(fAddr);
    const hasAddr = hasStructuredAddressData(cleanedAddr);
    const formattedAddress = hasAddr ? formatStructuredAddress(cleanedAddr) : '';
    const parsedLimit = Number(String(fLimiteCredito || '').replace(',', '.'));
    const validLimit = Number.isFinite(parsedLimit) && parsedLimit > 0 ? parsedLimit : undefined;

    const draft: Partial<CompanyCustomer> = {
      cli: client.id,
      tipoPessoa: fTipoPessoa,
      nome: fNome.trim(),
      nomeFantasia: fNomeFantasia.trim() || undefined,
      documento: fDocumento.trim() || undefined,
      inscricaoEstadual: fTipoPessoa === 'pj' ? fIe.trim() || undefined : undefined,
      inscricaoMunicipal: fTipoPessoa === 'pj' ? fIm.trim() || undefined : undefined,
      categoria: fCategoria,
      status: fStatus,
      contatoNome: fContatoNome.trim() || undefined,
      telefone: fTelefone.trim() || undefined,
      whatsapp: fWhatsapp.trim() || undefined,
      email: fEmail.trim() || undefined,
      endereco: formattedAddress || undefined,
      enderecoDetalhado: hasAddr ? cleanedAddr : undefined,
      condicaoPagamento: fCondicaoPgto || undefined,
      formaPagamentoPreferencial: fFormaPgto || undefined,
      limiteCredito: validLimit,
      observacoes: fObservacoes.trim() || undefined,
    };

    const validation = validateCompanyCustomerInput(
      draft,
      resolvedCustomers,
      editingCustomer?.id,
    );
    if (!validation.valid) {
      setFormErrors(validation.errors);
      setFormTab('identificacao');
      return;
    }

    const now = todayIso();

    // Case 1: Editing a client synced from APEX's accounting office portfolio (`state.c`)
    if (editingCustomer?.linkedOfficeClientId && isApexSelfOffice) {
      const targetOfficeId = editingCustomer.linkedOfficeClientId;
      onUpdateState(
        (prev) => ({
          ...prev,
          c: prev.c.map((c) =>
            c.id === targetOfficeId
              ? {
                  ...c,
                  nome: draft.nome || c.nome,
                  doc: draft.documento ?? c.doc,
                  tel: draft.telefone ?? draft.whatsapp ?? c.tel,
                  email: draft.email ?? c.email,
                  end: draft.endereco ?? c.end,
                  enderecoDetalhado: draft.enderecoDetalhado ?? c.enderecoDetalhado,
                  st: draft.status === 'inativo' ? 'inativo' : 'ativo',
                  obs: draft.observacoes ?? c.obs,
                  atualizadoEm: now,
                  atualizadoPor: actorName,
                }
              : c,
          ),
        }),
        `Atualizou cliente ${draft.nome} na carteira APEX`,
      );
      setFormOpen(false);
      resetForm();
      onNotify(`Cliente "${draft.nome}" atualizado com sucesso.`, true);
      return;
    }

    // Case 2: Creating or editing a company customer record in `state.companyCustomers`
    const isEditing = Boolean(editingCustomer);
    const shouldCreateOfficeClient =
      !isEditing && isApexSelfOffice && fSyncOfficePortfolio;

    onUpdateState((prev) => {
      if (shouldCreateOfficeClient) {
        const newOfficeClientId = uid();
        const nextOfficeClient: Client = {
          id: newOfficeClientId,
          codigo: generateNextClientCode(prev.c || []),
          nome: draft.nome || '',
          doc: draft.documento || '',
          tel: draft.telefone || draft.whatsapp || '',
          email: draft.email || '',
          end: draft.endereco || '',
          enderecoDetalhado: draft.enderecoDetalhado,
          obs: draft.observacoes || '',
          st: draft.status === 'inativo' ? 'inativo' : 'ativo',
          pt: {
            on: true,
            token: `ptk-${newOfficeClientId.slice(0, 8)}`,
            p: { ...DEFAULT_PERMISSIONS },
          },
          atualizadoEm: now,
          atualizadoPor: actorName,
        };
        return {
          ...prev,
          c: [...(prev.c || []), nextOfficeClient],
        };
      }

      const prevList = prev.companyCustomers || [];
      if (isEditing && editingCustomer) {
        const updatedRecord = normalizeCompanyCustomerRecord(
          {
            ...editingCustomer,
            ...draft,
            id: editingCustomer.id,
            codigo: editingCustomer.codigo,
            cli: client.id,
            tipoPessoa: draft.tipoPessoa || 'pj',
            nome: draft.nome || editingCustomer.nome,
            categoria: draft.categoria || 'comercio',
            status: draft.status || 'ativo',
            criadoEm: editingCustomer.criadoEm,
          },
          prevList,
          now,
        );
        return {
          ...prev,
          companyCustomers: prevList.map((item) =>
            item.id === editingCustomer.id ? updatedRecord : item,
          ),
        };
      }

      const newRecord = normalizeCompanyCustomerRecord(
        {
          id: uid(),
          cli: client.id,
          tipoPessoa: draft.tipoPessoa || 'pj',
          nome: draft.nome || '',
          nomeFantasia: draft.nomeFantasia,
          documento: draft.documento,
          inscricaoEstadual: draft.inscricaoEstadual,
          inscricaoMunicipal: draft.inscricaoMunicipal,
          categoria: draft.categoria || 'comercio',
          status: draft.status || 'ativo',
          contatoNome: draft.contatoNome,
          telefone: draft.telefone,
          whatsapp: draft.whatsapp,
          email: draft.email,
          endereco: draft.endereco,
          enderecoDetalhado: draft.enderecoDetalhado,
          condicaoPagamento: draft.condicaoPagamento,
          formaPagamentoPreferencial: draft.formaPagamentoPreferencial,
          limiteCredito: draft.limiteCredito,
          observacoes: draft.observacoes,
          origem: mode === 'portal' ? 'cliente' : 'escritorio',
          criadoPor: actorName,
        },
        prevList,
        now,
      );
      return {
        ...prev,
        companyCustomers: [newRecord, ...prevList],
      };
    }, `${isEditing ? 'Atualizou' : 'Cadastrou'} cliente ${draft.nome} de ${client.nome}`);

    setFormOpen(false);
    resetForm();
    onNotify(
      isEditing
        ? `Cliente "${draft.nome}" atualizado com sucesso.`
        : shouldCreateOfficeClient
          ? `Novo cliente "${draft.nome}" cadastrado na carteira APEX e na Área do Cliente.`
          : `Novo cliente "${draft.nome}" cadastrado para ${client.nome}.`,
      true,
    );
  };

  const handleDelete = async (customer: CompanyCustomer) => {
    if (!effectiveCanDelete) return;
    if (customer.linkedOfficeClientId) {
      onNotify(
        'Este cliente pertence à carteira contábil principal da APEX. Para excluí-lo, utilize o módulo Clientes do escritório.',
      );
      return;
    }

    const ok = await confirmDelete({
      entityName: `${customer.codigo} · ${customer.nome}`,
      entityKind: 'cliente cadastrado',
      extraWarning: `Este cliente será removido permanentemente do cadastro de ${client.nome}.`,
    });
    if (!ok) return;

    onUpdateState(
      (prev) => ({
        ...prev,
        companyCustomers: (prev.companyCustomers || []).filter((item) => item.id !== customer.id),
      }),
      `Excluiu cliente ${customer.nome} de ${client.nome}`,
    );
    onNotify(`Cliente "${customer.nome}" removido.`, true);
  };

  const handleExportCsv = () => {
    if (!filteredCustomers.length) return;
    const csv = buildCompanyCustomersCsv(filteredCustomers);
    const slug = client.nome
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '');
    triggerDownload(
      `clientes-${slug || 'empresa'}-${todayIso()}.csv`,
      new Blob([csv], { type: 'text/csv;charset=utf-8' }),
    );
    onNotify(`${filteredCustomers.length} cliente(s) exportado(s) em CSV.`, true);
  };

  return (
    <div className="space-y-4" data-testid="company-customers-workspace">
      {/* Header Surface */}
      <div className="rounded-2xl border border-[#D8E1EE] dark:border-[#1B3050] bg-white dark:bg-[#0D1B33] p-4 sm:p-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <Users className="h-4.5 w-4.5 text-[#0F766E] dark:text-[#E5BD59] shrink-0" />
              <h3 className="font-display text-base font-extrabold text-[#0A1D3B] dark:text-[#F1F5FB] truncate">
                Clientes de {client.nome}
              </h3>
            </div>
            <p className="mt-1 text-xs text-[#4A5E7A] dark:text-[#9DB2CE]">
              {isApexSelfOffice
                ? 'Central de clientes da APEX: exibe automaticamente todas as empresas cadastradas na carteira do escritório e clientes diretos cadastrados nesta área.'
                : `Base exclusiva e isolada de clientes cadastrados de ${client.nome}. Nenhum dado é compartilhado com outras empresas.`}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {isClientArea && onTogglePortalFeature && (
              <label className="inline-flex items-center gap-2 rounded-xl border border-[#DCE5F2] dark:border-[#1B3050] bg-[#F8FAFD] dark:bg-[#091529] px-3 py-2 text-xs font-bold text-[#0A1D3B] dark:text-[#E2E8F0] cursor-pointer select-none whitespace-nowrap">
                <input
                  type="checkbox"
                  checked={Boolean(portalFeatureEnabled)}
                  onChange={(e) => onTogglePortalFeature(e.target.checked)}
                  className="h-4 w-4 rounded accent-[#0A1D3B] dark:accent-[#E5BD59] cursor-pointer"
                />
                <span>Liberado no Portal</span>
              </label>
            )}

            <button
              type="button"
              data-testid="company-customers-report-btn"
              onClick={() => setReportModalOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#D8E1EE] dark:border-[#22314D] bg-white dark:bg-[#111F36] px-3 py-2 text-xs font-bold text-[#0A1D3B] dark:text-[#E2E8F0] hover:border-[#0D7B7B] transition cursor-pointer whitespace-nowrap"
            >
              <FileText className="h-3.5 w-3.5 text-[#0D7B7B] dark:text-[#5EEAD4]" />
              Relatório PDF
            </button>

            {filteredCustomers.length > 0 && (
              <button
                type="button"
                onClick={handleExportCsv}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[#D8E1EE] dark:border-[#22314D] bg-white dark:bg-[#111F36] px-3 py-2 text-xs font-bold text-[#0A1D3B] dark:text-[#E2E8F0] hover:bg-[#F4F7FC] dark:hover:bg-[#162947] transition cursor-pointer whitespace-nowrap"
              >
                <Download className="h-3.5 w-3.5" />
                Exportar CSV
              </button>
            )}

            {effectiveCanCreate && (
              <button
                type="button"
                data-testid="company-customers-new-btn"
                onClick={openCreateModal}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#0A1D3D] dark:bg-[#D4A437] text-white dark:text-[#0B1424] px-3.5 py-2 text-xs font-extrabold hover:brightness-110 transition cursor-pointer whitespace-nowrap shadow-xs"
              >
                <UserPlus className="h-3.5 w-3.5" />
                Novo cliente
              </button>
            )}
          </div>
        </div>

        {/* KPI Strip */}
        <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <KpiCard
            title="Total de clientes"
            value={String(kpis.total)}
            subtitle={`${kpis.ativos} ativo(s) · ${kpis.inativos} inativo(s)`}
            accentColor="#0B2042"
          />
          <KpiCard
            title="Perfil cadastral"
            value={`${kpis.pj} PJ · ${kpis.pf} PF`}
            subtitle="Empresas e pessoas físicas"
            accentColor="#0F766E"
          />
          <KpiCard
            title="A receber vinculado"
            value={brl(kpis.totalReceberAberto)}
            subtitle={`${kpis.countReceberAberto} título(s) em aberto`}
            accentColor={kpis.totalReceberAberto > 0 ? '#B86E00' : '#0E7A4F'}
          />
          <KpiCard
            title={isApexSelfOffice ? 'Carteira contábil APEX' : 'Isolamento de dados'}
            value={isApexSelfOffice ? String(kpis.carteiraApex) : 'Exclusivo'}
            subtitle={
              isApexSelfOffice
                ? `${kpis.total - kpis.carteiraApex} cadastro(s) direto(s)`
                : `Visível apenas para ${client.nome}`
            }
            accentColor="#0E7A4F"
          />
        </div>

        {/* Filter Bar */}
        <div className="mt-4 grid grid-cols-1 md:grid-cols-12 gap-2.5">
          <div className="md:col-span-5 relative">
            <Search className="h-4 w-4 text-[#64748B] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              data-testid="company-customers-search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar por nome, CPF/CNPJ, código, contato ou e-mail..."
              className="w-full rounded-xl border border-[#DCE5F2] dark:border-[#22314D] bg-[#F8FAFD] dark:bg-[#091529] pl-9 pr-3 py-2 text-xs text-[#0A1D3B] dark:text-[#F1F5FB] focus:outline-none focus:border-[#0D9488] dark:focus:border-[#D4A437]"
            />
          </div>

          <select
            aria-label="Filtrar por situação do cliente"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as CompanyCustomerStatus | 'todos')}
            className="md:col-span-2 rounded-xl border border-[#DCE5F2] dark:border-[#22314D] bg-[#F8FAFD] dark:bg-[#091529] px-3 py-2 text-xs font-semibold text-[#0A1D3B] dark:text-[#F1F5FB]"
          >
            <option value="todos">Todas situações</option>
            <option value="ativo">Somente ativos</option>
            <option value="inativo">Somente inativos</option>
          </select>

          <select
            aria-label="Filtrar por tipo de pessoa"
            value={personFilter}
            onChange={(e) => setPersonFilter(e.target.value as CompanyCustomerPersonType | 'todos')}
            className="md:col-span-2 rounded-xl border border-[#DCE5F2] dark:border-[#22314D] bg-[#F8FAFD] dark:bg-[#091529] px-3 py-2 text-xs font-semibold text-[#0A1D3B] dark:text-[#F1F5FB]"
          >
            <option value="todos">Todos (PJ e PF)</option>
            <option value="pj">Pessoa Jurídica (PJ)</option>
            <option value="pf">Pessoa Física (PF)</option>
          </select>

          <select
            aria-label="Filtrar por categoria do cliente"
            value={categoryFilter}
            onChange={(e) =>
              setCategoryFilter(e.target.value as CompanyCustomerCategory | 'todas')
            }
            className="md:col-span-3 rounded-xl border border-[#DCE5F2] dark:border-[#22314D] bg-[#F8FAFD] dark:bg-[#091529] px-3 py-2 text-xs font-semibold text-[#0A1D3B] dark:text-[#F1F5FB]"
          >
            <option value="todas">Todas categorias</option>
            {COMPANY_CUSTOMER_CATEGORIES.map((cat) => (
              <option key={cat.value} value={cat.value}>
                {cat.label}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Customers Table */}
      <div className="rounded-2xl border border-[#D8E1EE] dark:border-[#1B3050] bg-white dark:bg-[#0D1B33] overflow-hidden">
        {filteredCustomers.length > 0 ? (
          <div className="overflow-x-auto">
            <table className="w-full text-sm border-collapse min-w-[760px]" data-testid="company-customers-table">
              <thead>
                <tr className="bg-[#EEF3FA] dark:bg-[#132542] text-left text-[11px] font-bold uppercase tracking-wider text-[#4A5E7A] dark:text-[#9DB2CE]">
                  <th className="px-4 py-3">Código</th>
                  <th className="px-4 py-3">Cliente / Documento</th>
                  <th className="px-4 py-3">Contato</th>
                  <th className="px-4 py-3">Categoria / Condição</th>
                  <th className="px-4 py-3">Situação</th>
                  <th className="px-4 py-3 text-right">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E3EAF4] dark:divide-[#1B3050]">
                {filteredCustomers.map((customer) => {
                  const statusMeta =
                    COMPANY_CUSTOMER_STATUS_META[customer.status] ||
                    COMPANY_CUSTOMER_STATUS_META.ativo;
                  return (
                    <tr
                      key={customer.id}
                      className="hover:bg-[#F4F7FC] dark:hover:bg-[#132542]/60 transition-colors"
                    >
                      <td className="px-4 py-3 align-top whitespace-nowrap">
                        <div className="font-mono-num text-xs font-extrabold text-[#0A1D3B] dark:text-[#F1F5FB]">
                          {customer.codigo}
                        </div>
                        <div className="text-[11px] text-[#4A5E7A] dark:text-[#9DB2CE] mt-0.5">
                          {customer.tipoPessoa === 'pj' ? 'PJ' : 'PF'}
                          {customer.linkedOfficeClientId && (
                            <>
                              <span aria-hidden="true" className="mx-1">·</span>
                              <span className="font-semibold text-[#0F766E] dark:text-[#5EEAD4]">
                                Carteira APEX
                              </span>
                            </>
                          )}
                        </div>
                      </td>

                      <td className="px-4 py-3 align-top">
                        <div className="font-bold text-[#0A1D3B] dark:text-[#F1F5FB] leading-snug">
                          {customer.nome}
                        </div>
                        <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-[#4A5E7A] dark:text-[#9DB2CE]">
                          {customer.nomeFantasia && (
                            <>
                              <span>{customer.nomeFantasia}</span>
                              <span aria-hidden="true">·</span>
                            </>
                          )}
                          <span className="font-mono-num">
                            {customer.documento || 'Documento não informado'}
                          </span>
                        </div>
                      </td>

                      <td className="px-4 py-3 align-top">
                        <div className="text-xs font-semibold text-[#0A1D3B] dark:text-[#E2E8F0]">
                          {customer.contatoNome || customer.telefone || customer.whatsapp || '—'}
                        </div>
                        <div className="mt-0.5 text-[11px] text-[#4A5E7A] dark:text-[#9DB2CE] space-y-0.5">
                          {(customer.telefone || customer.whatsapp) && customer.contatoNome && (
                            <div className="font-mono-num">
                              {customer.whatsapp || customer.telefone}
                            </div>
                          )}
                          {customer.email && <div className="truncate max-w-[220px]">{customer.email}</div>}
                        </div>
                      </td>

                      <td className="px-4 py-3 align-top whitespace-nowrap">
                        <div className="text-xs font-semibold text-[#0A1D3B] dark:text-[#E2E8F0]">
                          {getCompanyCustomerCategoryShortLabel(customer.categoria)}
                        </div>
                        <div className="mt-0.5 text-[11px] text-[#4A5E7A] dark:text-[#9DB2CE]">
                          {[customer.condicaoPagamento, customer.formaPagamentoPreferencial]
                            .filter(Boolean)
                            .join(' · ') || 'Padrão'}
                        </div>
                      </td>

                      <td className="px-4 py-3 align-top whitespace-nowrap">
                        <StatusLabel tone={statusMeta.tone} label={statusMeta.label} />
                      </td>

                      <td className="px-4 py-3 align-top text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-2.5">
                          <button
                            type="button"
                            onClick={() => setViewingCustomer(customer)}
                            className="inline-flex items-center gap-1 text-xs font-bold text-[#14366B] dark:text-[#8BB7F6] hover:underline cursor-pointer"
                          >
                            <Eye className="h-3.5 w-3.5" />
                            Ver
                          </button>
                          {effectiveCanEdit && (
                            <button
                              type="button"
                              onClick={() => openEditModal(customer)}
                              className="inline-flex items-center gap-1 text-xs font-bold text-[#8A6512] dark:text-[#E5BD59] hover:underline cursor-pointer"
                            >
                              <Edit3 className="h-3.5 w-3.5" />
                              Editar
                            </button>
                          )}
                          {effectiveCanDelete && !customer.linkedOfficeClientId && (
                            <button
                              type="button"
                              onClick={() => handleDelete(customer)}
                              className="inline-flex items-center gap-1 text-xs font-bold text-[#B9382C] dark:text-[#F07B6E] hover:underline cursor-pointer"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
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
        ) : (
          <div className="p-10 text-center space-y-3">
            <Users className="h-8 w-8 mx-auto text-[#8A6512] dark:text-[#E5BD59] opacity-70" />
            <div className="text-sm font-bold text-[#0A1D3B] dark:text-[#F1F5FB]">
              {resolvedCustomers.length === 0
                ? `Nenhum cliente cadastrado ainda para ${client.nome}`
                : 'Nenhum cliente encontrado com os filtros aplicados'}
            </div>
            <p className="text-xs text-[#4A5E7A] dark:text-[#9DB2CE] max-w-md mx-auto">
              {resolvedCustomers.length === 0
                ? 'Cadastre os clientes da sua empresa para manter os dados organizados e agilizar lançamentos de contas a receber, recibos e orçamentos.'
                : 'Tente limpar a busca ou alterar os filtros de situação, tipo ou categoria.'}
            </p>
            {effectiveCanCreate && resolvedCustomers.length === 0 && (
              <button
                type="button"
                onClick={openCreateModal}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#0A1D3D] dark:bg-[#D4A437] text-white dark:text-[#0B1424] px-4 py-2 text-xs font-extrabold hover:brightness-110 transition cursor-pointer"
              >
                <UserPlus className="h-3.5 w-3.5" />
                Cadastrar primeiro cliente
              </button>
            )}
          </div>
        )}
      </div>

      {/* Create / Edit Modal */}
      <Modal
        open={formOpen}
        onClose={() => {
          setFormOpen(false);
          resetForm();
        }}
        title={
          editingCustomer
            ? `Editar cliente · ${editingCustomer.codigo}`
            : `Novo cliente de ${client.nome}`
        }
        maxWidthClass="max-w-3xl"
      >
        <form onSubmit={handleSave} className="space-y-4" data-testid="company-customer-modal">
          {formErrors.length > 0 && (
            <div className="rounded-xl border border-[#E5A099] dark:border-[#6E2720] bg-[#FEF2F2] dark:bg-[#3A1614] p-3 text-xs text-[#991B1B] dark:text-[#FCA5A5] space-y-1">
              {formErrors.map((err, idx) => (
                <div key={idx} className="font-semibold">
                  {err}
                </div>
              ))}
            </div>
          )}

          {/* Section Switcher */}
          <div className="inline-flex rounded-xl border border-[#DCE5F2] dark:border-[#1B3050] bg-[#F2F6FC] dark:bg-[#091529] p-1 text-xs">
            {(
              [
                ['identificacao', '1. Identificação'],
                ['contato', '2. Contato e Endereço'],
                ['comercial', '3. Condições Comerciais'],
              ] as const
            ).map(([tabId, tabLabel]) => (
              <button
                key={tabId}
                type="button"
                onClick={() => setFormTab(tabId)}
                className={`px-3 py-1.5 rounded-lg font-bold transition cursor-pointer whitespace-nowrap ${
                  formTab === tabId
                    ? 'bg-[#0A1D3D] dark:bg-[#D4A437] text-white dark:text-[#0B1424]'
                    : 'text-[#4A5E7A] dark:text-[#9DB2CE] hover:text-[#0A1D3B] dark:hover:text-white'
                }`}
              >
                {tabLabel}
              </button>
            ))}
          </div>

          {formTab === 'identificacao' && (
            <div className="space-y-3.5">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <label className="block text-xs font-bold text-[#0A1D3B] dark:text-[#E2E8F0]">
                  Tipo de Pessoa
                  <select
                    data-testid="company-customer-input-tipo"
                    value={fTipoPessoa}
                    onChange={(e) => setFTipoPessoa(e.target.value as CompanyCustomerPersonType)}
                    className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal"
                  >
                    <option value="pj">Pessoa Jurídica (CNPJ)</option>
                    <option value="pf">Pessoa Física (CPF)</option>
                  </select>
                </label>

                <label className="block text-xs font-bold text-[#0A1D3B] dark:text-[#E2E8F0]">
                  Categoria
                  <select
                    value={fCategoria}
                    onChange={(e) => setFCategoria(e.target.value as CompanyCustomerCategory)}
                    className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal"
                  >
                    {COMPANY_CUSTOMER_CATEGORIES.map((cat) => (
                      <option key={cat.value} value={cat.value}>
                        {cat.label}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="block text-xs font-bold text-[#0A1D3B] dark:text-[#E2E8F0]">
                  Situação
                  <select
                    value={fStatus}
                    onChange={(e) => setFStatus(e.target.value as CompanyCustomerStatus)}
                    className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal"
                  >
                    <option value="ativo">Ativo</option>
                    <option value="inativo">Inativo</option>
                  </select>
                </label>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="block text-xs font-bold text-[#0A1D3B] dark:text-[#E2E8F0]">
                  {fTipoPessoa === 'pj' ? 'Razão Social / Nome da Empresa *' : 'Nome Completo *'}
                  <input
                    type="text"
                    required
                    data-testid="company-customer-input-nome"
                    value={fNome}
                    onChange={(e) => setFNome(e.target.value)}
                    placeholder={
                      fTipoPessoa === 'pj'
                        ? 'Ex.: Comércio Horizonte Ltda'
                        : 'Ex.: João Paulo Nogueira'
                    }
                    className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal"
                  />
                </label>

                <label className="block text-xs font-bold text-[#0A1D3B] dark:text-[#E2E8F0]">
                  {fTipoPessoa === 'pj' ? 'Nome Fantasia / Apelido' : 'Apelido / Referência'}
                  <input
                    type="text"
                    data-testid="company-customer-input-fantasia"
                    value={fNomeFantasia}
                    onChange={(e) => setFNomeFantasia(e.target.value)}
                    placeholder="Opcional"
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

                {fTipoPessoa === 'pj' && (
                  <>
                    <label className="block text-xs font-bold text-[#0A1D3B] dark:text-[#E2E8F0]">
                      Inscrição Estadual (IE)
                      <input
                        type="text"
                        value={fIe}
                        onChange={(e) => setFIe(e.target.value)}
                        placeholder="Isento ou número IE"
                        className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-mono-num font-normal"
                      />
                    </label>
                    <label className="block text-xs font-bold text-[#0A1D3B] dark:text-[#E2E8F0]">
                      Inscrição Municipal (IM)
                      <input
                        type="text"
                        value={fIm}
                        onChange={(e) => setFIm(e.target.value)}
                        placeholder="Opcional"
                        className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-mono-num font-normal"
                      />
                    </label>
                  </>
                )}
              </div>

              {!editingCustomer && isApexSelfOffice && (
                <div className="rounded-xl border border-[#DCE5F2] dark:border-[#1B3050] bg-[#FAFBFD] dark:bg-[#0A1424]/70 p-3">
                  <label className="inline-flex items-start gap-2.5 text-xs text-[#0A1D3B] dark:text-[#E2E8F0] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={fSyncOfficePortfolio}
                      onChange={(e) => setFSyncOfficePortfolio(e.target.checked)}
                      className="mt-0.5 h-4 w-4 rounded accent-[#0A1D3B] dark:accent-[#E5BD59] cursor-pointer"
                    />
                    <span>
                      <strong className="block font-bold">
                        Também incluir como empresa cliente na carteira contábil da APEX
                      </strong>
                      <span className="text-[#4A5E7A] dark:text-[#9DB2CE]">
                        Marque apenas se esta empresa terá gestão contábil, contratos e portal próprio no escritório.
                      </span>
                    </span>
                  </label>
                </div>
              )}
            </div>
          )}

          {formTab === 'contato' && (
            <div className="space-y-3.5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="block text-xs font-bold text-[#0A1D3B] dark:text-[#E2E8F0]">
                  Pessoa de Contato / Responsável
                  <input
                    type="text"
                    data-testid="company-customer-input-contato"
                    value={fContatoNome}
                    onChange={(e) => setFContatoNome(e.target.value)}
                    placeholder="Ex.: Mariana Alves"
                    className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal"
                  />
                </label>

                <label className="block text-xs font-bold text-[#0A1D3B] dark:text-[#E2E8F0]">
                  E-mail
                  <input
                    type="email"
                    data-testid="company-customer-input-email"
                    value={fEmail}
                    onChange={(e) => setFEmail(e.target.value)}
                    placeholder="contato@cliente.com.br"
                    className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal"
                  />
                </label>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <TypedPhoneInput
                  compact
                  label="Telefone"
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

              <AddressFields
                value={fAddr}
                onChange={setFAddr}
                compact
                showSummaryPreview
                title="Endereço do cliente (busca automática por CEP)"
              />
            </div>
          )}

          {formTab === 'comercial' && (
            <div className="space-y-3.5">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <label className="block text-xs font-bold text-[#0A1D3B] dark:text-[#E2E8F0]">
                  Condição de Pagamento
                  <select
                    value={fCondicaoPgto}
                    onChange={(e) => setFCondicaoPgto(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal"
                  >
                    {COMPANY_CUSTOMER_PAYMENT_TERMS.map((term) => (
                      <option key={term} value={term}>
                        {term}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="block text-xs font-bold text-[#0A1D3B] dark:text-[#E2E8F0]">
                  Forma de Pagamento Preferencial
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

                <label className="block text-xs font-bold text-[#0A1D3B] dark:text-[#E2E8F0]">
                  Limite de Crédito (R$)
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={fLimiteCredito}
                    onChange={(e) => setFLimiteCredito(e.target.value)}
                    placeholder="0,00"
                    className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-mono-num font-normal"
                  />
                </label>
              </div>

              <label className="block text-xs font-bold text-[#0A1D3B] dark:text-[#E2E8F0]">
                Observações Comerciais
                <textarea
                  rows={3}
                  value={fObservacoes}
                  onChange={(e) => setFObservacoes(e.target.value)}
                  placeholder="Preferências de entrega, faturamento, dia de pagamento ou observações gerais..."
                  className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal"
                />
              </label>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-[#E3EAF4] dark:border-[#1B3050]">
            <div className="text-[11px] text-[#4A5E7A] dark:text-[#9DB2CE]">
              Empresa vinculada:{' '}
              <strong className="text-[#0A1D3B] dark:text-[#F1F5FB]">{client.nome}</strong>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setFormOpen(false);
                  resetForm();
                }}
                className="rounded-xl border border-[#D8E1EE] dark:border-[#22314D] px-4 py-2 text-xs font-bold text-[#4A5E7A] dark:text-[#CBD5E1] hover:bg-[#F4F7FC] dark:hover:bg-[#162947] cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                data-testid="company-customer-save-btn"
                className="rounded-xl bg-[#0A1D3D] dark:bg-[#D4A437] text-white dark:text-[#0B1424] px-4 py-2 text-xs font-extrabold hover:brightness-110 transition cursor-pointer"
              >
                {editingCustomer ? 'Salvar alterações' : 'Cadastrar cliente'}
              </button>
            </div>
          </div>
        </form>
      </Modal>

      {/* View Details Modal */}
      <Modal
        open={Boolean(viewingCustomer)}
        onClose={() => setViewingCustomer(null)}
        title={
          viewingCustomer
            ? `${viewingCustomer.codigo} · ${viewingCustomer.nome}`
            : 'Detalhes do cliente'
        }
        maxWidthClass="max-w-2xl"
      >
        {viewingCustomer && (
          <div className="space-y-4 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#E3EAF4] dark:border-[#1B3050]">
              <div className="space-y-0.5">
                <div className="text-sm font-extrabold text-[#0A1D3B] dark:text-[#F1F5FB]">
                  {viewingCustomer.nome}
                </div>
                <div className="text-[#4A5E7A] dark:text-[#9DB2CE]">
                  {viewingCustomer.tipoPessoa === 'pj' ? 'Pessoa Jurídica' : 'Pessoa Física'}
                  <span aria-hidden="true" className="mx-1.5">·</span>
                  <span className="font-mono-num">
                    {viewingCustomer.documento || 'Documento não informado'}
                  </span>
                  <span aria-hidden="true" className="mx-1.5">·</span>
                  <span>{getCompanyCustomerCategoryLabel(viewingCustomer.categoria)}</span>
                </div>
              </div>
              <StatusLabel
                tone={
                  (
                    COMPANY_CUSTOMER_STATUS_META[viewingCustomer.status] ||
                    COMPANY_CUSTOMER_STATUS_META.ativo
                  ).tone
                }
                label={
                  (
                    COMPANY_CUSTOMER_STATUS_META[viewingCustomer.status] ||
                    COMPANY_CUSTOMER_STATUS_META.ativo
                  ).label
                }
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <div className="text-[11px] font-bold uppercase tracking-wider text-[#4A5E7A] dark:text-[#9DB2CE]">
                  Contato
                </div>
                {viewingCustomer.contatoNome && (
                  <div className="flex items-center gap-1.5 text-[#0A1D3B] dark:text-[#F1F5FB]">
                    <Building2 className="h-3.5 w-3.5 text-[#64748B]" />
                    <span>{viewingCustomer.contatoNome}</span>
                  </div>
                )}
                {(viewingCustomer.telefone || viewingCustomer.whatsapp) && (
                  <div className="flex items-center gap-1.5 font-mono-num text-[#0A1D3B] dark:text-[#F1F5FB]">
                    <Phone className="h-3.5 w-3.5 text-[#64748B]" />
                    <span>{viewingCustomer.whatsapp || viewingCustomer.telefone}</span>
                  </div>
                )}
                {viewingCustomer.email && (
                  <div className="flex items-center gap-1.5 text-[#0A1D3B] dark:text-[#F1F5FB]">
                    <Mail className="h-3.5 w-3.5 text-[#64748B]" />
                    <span>{viewingCustomer.email}</span>
                  </div>
                )}
                {viewingCustomer.endereco && (
                  <div className="flex items-start gap-1.5 text-[#0A1D3B] dark:text-[#F1F5FB]">
                    <MapPin className="h-3.5 w-3.5 text-[#64748B] shrink-0 mt-0.5" />
                    <span>{viewingCustomer.endereco}</span>
                  </div>
                )}
              </div>

              <div className="space-y-1.5">
                <div className="text-[11px] font-bold uppercase tracking-wider text-[#4A5E7A] dark:text-[#9DB2CE]">
                  Condições Comerciais
                </div>
                <div>
                  <span className="text-[#4A5E7A] dark:text-[#9DB2CE]">Condição: </span>
                  <strong className="text-[#0A1D3B] dark:text-[#F1F5FB]">
                    {viewingCustomer.condicaoPagamento || 'Não definida'}
                  </strong>
                </div>
                <div>
                  <span className="text-[#4A5E7A] dark:text-[#9DB2CE]">Forma preferencial: </span>
                  <strong className="text-[#0A1D3B] dark:text-[#F1F5FB]">
                    {viewingCustomer.formaPagamentoPreferencial || 'Não definida'}
                  </strong>
                </div>
                {typeof viewingCustomer.limiteCredito === 'number' &&
                  viewingCustomer.limiteCredito > 0 && (
                    <div>
                      <span className="text-[#4A5E7A] dark:text-[#9DB2CE]">Limite de crédito: </span>
                      <strong className="font-mono-num text-[#0A1D3B] dark:text-[#F1F5FB]">
                        {brl(viewingCustomer.limiteCredito)}
                      </strong>
                    </div>
                  )}
                {viewingCustomer.criadoEm && (
                  <div>
                    <span className="text-[#4A5E7A] dark:text-[#9DB2CE]">Cadastrado em: </span>
                    <span className="font-mono-num text-[#0A1D3B] dark:text-[#F1F5FB]">
                      {formatDate(viewingCustomer.criadoEm)}
                    </span>
                  </div>
                )}
              </div>
            </div>

            {viewingCustomer.observacoes && (
              <div className="rounded-xl border border-[#DCE5F2] dark:border-[#1B3050] bg-[#F8FAFD] dark:bg-[#091529] p-3">
                <div className="text-[11px] font-bold uppercase tracking-wider text-[#4A5E7A] dark:text-[#9DB2CE] mb-1">
                  Observações
                </div>
                <p className="text-[#0A1D3B] dark:text-[#E2E8F0] whitespace-pre-wrap">
                  {viewingCustomer.observacoes}
                </p>
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2 border-t border-[#E3EAF4] dark:border-[#1B3050]">
              {effectiveCanEdit && (
                <button
                  type="button"
                  onClick={() => {
                    const target = viewingCustomer;
                    setViewingCustomer(null);
                    openEditModal(target);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#0A1D3D] dark:bg-[#D4A437] text-white dark:text-[#0B1424] px-3.5 py-2 text-xs font-extrabold hover:brightness-110 cursor-pointer"
                >
                  <Edit3 className="h-3.5 w-3.5" />
                  Editar cadastro
                </button>
              )}
              <button
                type="button"
                onClick={() => setViewingCustomer(null)}
                className="rounded-xl border border-[#D8E1EE] dark:border-[#22314D] px-3.5 py-2 text-xs font-bold text-[#4A5E7A] dark:text-[#CBD5E1] cursor-pointer"
              >
                Fechar
              </button>
            </div>
          </div>
        )}
      </Modal>

      <UnifiedReportModal
        open={reportModalOpen}
        state={state}
        reportKey="cad_clientes_empresa"
        context={
          isApexSelfOffice
            ? 'apex_proprio'
            : mode === 'portal'
              ? 'area_cliente'
              : 'escritorio_em_nome_cliente'
        }
        targetClientId={client.id}
        allowCompanySwitch={false}
        actorName={actorName}
        onClose={() => setReportModalOpen(false)}
        onUpdateState={readOnly ? undefined : onUpdateState}
        onPreviewFile={onPreviewFile}
        onNotify={onNotify}
      />
    </div>
  );
}
