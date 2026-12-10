import { ChangeEvent, FormEvent, useMemo, useRef, useState } from 'react';
import {
  ArrowDownCircle,
  ArrowUpCircle,
  Ban,
  Building2,
  CheckCircle2,
  Clock,
  Download,
  Eye,
  FileText,
  Link2,
  Paperclip,
  Pencil,
  Plus,
  ReceiptText,
  RotateCcw,
  Search,
  Send,
  Trash2,
  Wallet,
  X,
} from 'lucide-react';
import {
  AppState,
  BookkeepingEntry,
  BookkeepingRecurrence,
  BookkeepingStatus,
  BookkeepingType,
  Client,
  ClientFinancialBill,
} from '../types/apex';
import {
  CLIENT_BILL_CATEGORIES,
  CLIENT_CASH_ACCOUNTS,
  CLIENT_CASH_CATEGORIES,
  CLIENT_COST_CENTERS,
  CLIENT_RECURRENCE_OPTIONS,
  filterClientBills,
  filterClientCashEntries,
} from '../utils/clientPortalWorkspace';
import { downloadDocumentWithRecovery } from '../utils/documentRecovery';
import { PAYMENT_METHODS } from '../utils/finance';
import { brl, formatDate, todayIso, uid } from '../utils/format';
import { generateFinancialTitlePdf } from '../utils/pdfReceipt';
import { storeUploadedBlob, triggerDownload } from '../utils/storage';
import {
  extractSourceLedgerIdFromPortalBill,
  isLedgerMirroredPortalBillId,
  propagatePortalBillEditToLedger,
  propagatePortalBillSettlementToLedger,
  SYNCED_APEX_RECEIVABLE_CLIENT_PAYABLE_PREFIX,
  SYNCED_LEDGER_PORTAL_BILL_PREFIX,
} from '../utils/receivablesSync';
import { isSelfOfficeClient } from '../utils/selfOfficeClient';
import { resolveCompanyCustomersForCompany } from '../utils/companyCustomers';
import {
  buildCompanyFinancialSnapshot,
  cancelBillWithSync,
  createBillWithIntercompanySync,
  getBillPaidAmount,
  getBillRemainingAmount,
  getBillSettlements,
  getBillStatus,
  resolveRegisteredCounterpartCompany,
  reverseBillSettlementWithSync,
  settleBillWithSync,
  updateBillWithIntercompanySync,
} from '../utils/unifiedFinancialEngine';
import {
  DocumentSigningSelection,
  resolveCompanyManualSignature,
} from '../utils/documentSignaturePipeline';
import {
  buildClientReceiptFromPortalBill,
  buildSettlementReceiptContextFromPortalBill,
  generateSettlementReceiptPdf,
  resolveNextPortalReceiptNumber,
  SettlementReceiptContext,
} from '../utils/settlementReceipt';
import { DocumentSigningOptionsPanel } from './DocumentSigningOptionsPanel';
import { PreviewTarget } from './FilePreviewModal';
import { FinancialSendModal, FinancialSendPayload } from './FinancialSendModal';
import { useConfirmAction } from './ConfirmDialogContext';
import { Modal } from './Modal';
import {
  SettlementConfirmationStep,
  SettlementReceiptModal,
} from './SettlementReceiptModal';
import { StatusLabel } from './StatusBadge';
import { UnifiedReportModal } from './UnifiedReportModal';

export type ClientFinancialWorkspaceMode =
  | 'entradas_saidas'
  | 'contas_pagar'
  | 'contas_receber';

interface ClientFinancialPortalWorkspaceProps {
  client: Client;
  state: AppState;
  mode: ClientFinancialWorkspaceMode;
  canCreate: boolean;
  canEdit: boolean;
  canDelete: boolean;
  canSyncCashFlow: boolean;
  readOnly?: boolean;
  /** Authenticated actor label recorded on every settlement (baixadoPor). */
  actorName?: string;
  /** Full registered company directory used strictly for intercompany AP↔AR counterpart resolution. */
  registeredCompanies?: Client[];
  /** When true, hides the office-only company directory dropdown to preserve tenant privacy. */
  isCompanyRestricted?: boolean;
  onUpdateState?: (updater: (prev: AppState) => AppState, auditAction?: string) => void;
  onPreviewFile?: (target: PreviewTarget) => void;
  onNotify: (msg: string, isOk?: boolean) => void;
}

const RECURRENCE_LABELS: Record<BookkeepingRecurrence, string> = {
  unico: 'Único',
  semanal: 'Semanal',
  mensal: 'Mensal',
  anual: 'Anual',
};

export function ClientFinancialPortalWorkspace({
  client,
  state,
  mode,
  canCreate,
  canEdit,
  canDelete,
  canSyncCashFlow,
  readOnly = false,
  actorName,
  registeredCompanies,
  isCompanyRestricted = false,
  onUpdateState,
  onPreviewFile,
  onNotify,
}: ClientFinancialPortalWorkspaceProps) {
  const { confirmAction, confirmDelete } = useConfirmAction();
  const today = todayIso();
  const currentMonth = today.slice(0, 7);
  const effectiveActorName = actorName?.trim() || client.nome;

  // Fluxo de Caixa (Entradas e Saídas) filters & complete registration state
  const [cashMonth, setCashMonth] = useState(currentMonth);
  const [cashTypeFilter, setCashTypeFilter] = useState<'todos' | 'entrada' | 'saida'>('todos');
  const [cashStatusFilter, setCashStatusFilter] = useState<'todos' | BookkeepingStatus>('todos');
  const [cashAccountFilter, setCashAccountFilter] = useState<string>('todas');
  const [cashSearch, setCashSearch] = useState('');

  const [showCashForm, setShowCashForm] = useState(false);
  const [reportModalOpen, setReportModalOpen] = useState(false);
  const unifiedReportKey =
    mode === 'entradas_saidas'
      ? 'fin_fluxo_caixa'
      : mode === 'contas_pagar'
        ? 'fin_contas_pagar'
        : 'fin_contas_receber';
  const unifiedReportContext = isSelfOfficeClient(client) ? 'apex_proprio' : 'area_cliente';
  const [editingCashId, setEditingCashId] = useState<string | null>(null);
  const [cashTipo, setCashTipo] = useState<BookkeepingType>('entrada');
  const [cashData, setCashData] = useState(today);
  const [cashCompetencia, setCashCompetencia] = useState(currentMonth);
  const [cashStatus, setCashStatus] = useState<BookkeepingStatus>('efetivado');
  const [cashCategoria, setCashCategoria] = useState<string>(CLIENT_CASH_CATEGORIES.entrada[0]);
  const [cashCentroCusto, setCashCentroCusto] = useState<string>(CLIENT_COST_CENTERS[0]);
  const [cashDescricao, setCashDescricao] = useState('');
  const [cashContraparte, setCashContraparte] = useState('');
  const [cashContraparteDoc, setCashContraparteDoc] = useState('');

  const companyCustomers = useMemo(
    () => resolveCompanyCustomersForCompany(state, client.id),
    [state, client.id],
  );
  const companySuppliers = useMemo(
    () => (state.suppliers || []).filter((s) => s.cli === client.id),
    [state.suppliers, client.id],
  );
  const [cashConta, setCashConta] = useState<string>(CLIENT_CASH_ACCOUNTS[0]);
  const [cashValor, setCashValor] = useState('');
  const [cashForma, setCashForma] = useState(PAYMENT_METHODS[0]);
  const [cashDocRef, setCashDocRef] = useState('');
  const [cashRecorrencia, setCashRecorrencia] = useState<BookkeepingRecurrence>('unico');
  const [cashTags, setCashTags] = useState('');
  const [cashObservacoes, setCashObservacoes] = useState('');
  const [cashAnexoFile, setCashAnexoFile] = useState<File | null>(null);
  const [cashAnexoExistente, setCashAnexoExistente] = useState<{
    aid?: string;
    nome?: string;
    url?: string;
  } | null>(null);
  const [savingCash, setSavingCash] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Contas a Pagar / Receber state
  const [billStatusFilter, setBillStatusFilter] = useState<
    'todos' | 'aberto' | 'vencido' | 'quitado'
  >('todos');
  const [showBillForm, setShowBillForm] = useState(false);
  const [editingBillId, setEditingBillId] = useState<string | null>(null);
  const [billDesc, setBillDesc] = useState('');
  const [billParty, setBillParty] = useState('');
  const [billPartyDoc, setBillPartyDoc] = useState('');
  const [billIntercompanyId, setBillIntercompanyId] = useState('');
  const [billCategory, setBillCategory] = useState<string>(
    mode === 'contas_receber'
      ? CLIENT_BILL_CATEGORIES.receber[0]
      : CLIENT_BILL_CATEGORIES.pagar[0],
  );
  const [billDue, setBillDue] = useState(today);
  const [billValue, setBillValue] = useState('');
  const [billMethod, setBillMethod] = useState(PAYMENT_METHODS[0]);
  const [billDocRef, setBillDocRef] = useState('');
  const [billObs, setBillObs] = useState('');
  const [syncToCashOnSettle, setSyncToCashOnSettle] = useState(true);
  const [sendModalPayload, setSendModalPayload] = useState<FinancialSendPayload | null>(null);

  // Settle confirmation & receipt state (never settle without explicit confirmation; supports partial & full)
  const [settleBillTarget, setSettleBillTarget] = useState<ClientFinancialBill | null>(null);
  const [settleBillAmount, setSettleBillAmount] = useState('');
  const [settleBillDate, setSettleBillDate] = useState(today);
  const [settleBillMethod, setSettleBillMethod] = useState(PAYMENT_METHODS[0]);
  const [settleBillNotes, setSettleBillNotes] = useState('');
  const [settleBillGenerateReceipt, setSettleBillGenerateReceipt] = useState(true);
  const [settleBillConfirmStep, setSettleBillConfirmStep] = useState(false);
  const [settleBillSigning, setSettleBillSigning] = useState<DocumentSigningSelection>({
    useManualSignature: false,
    useDigitalCertificate: false,
    certificateId: '',
  });
  const [portalReceiptModal, setPortalReceiptModal] = useState<{
    context: SettlementReceiptContext;
    justSettled: boolean;
    initialSelection?: DocumentSigningSelection;
  } | null>(null);

  const allowMutate = !readOnly && Boolean(onUpdateState);
  const effectiveCanCreate = allowMutate && canCreate;
  const effectiveCanEdit = allowMutate && canEdit;
  const effectiveCanDelete = allowMutate && canDelete;

  const companyDirectory = registeredCompanies || state.c || [];
  const otherRegisteredCompanies = useMemo(
    () =>
      companyDirectory
        .filter((c) => c.id !== client.id && c.st !== 'inativo')
        .sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR')),
    [companyDirectory, client.id],
  );

  // Unified financial snapshot for Previsto × Realizado without double-counting
  const unifiedCashSnapshot = useMemo(
    () =>
      buildCompanyFinancialSnapshot(
        state,
        client.id,
        { month: cashMonth || undefined },
        today,
      ),
    [state, client.id, cashMonth, today],
  );

  // Strictly isolated per-company cash entries
  const allClientCashEntries = useMemo(
    () => filterClientCashEntries(state.bookkeepingEntries, client.id, cashMonth || undefined, 'todos'),
    [state.bookkeepingEntries, client.id, cashMonth],
  );
  const visibleCashEntries = useMemo(
    () =>
      filterClientCashEntries(
        state.bookkeepingEntries,
        client.id,
        cashMonth || undefined,
        cashTypeFilter,
        {
          status: cashStatusFilter,
          conta: cashAccountFilter,
          search: cashSearch,
        },
      ),
    [
      state.bookkeepingEntries,
      client.id,
      cashMonth,
      cashTypeFilter,
      cashStatusFilter,
      cashAccountFilter,
      cashSearch,
    ],
  );

  const usedAccounts = useMemo(() => {
    const set = new Set<string>(CLIENT_CASH_ACCOUNTS);
    allClientCashEntries.forEach((entry) => {
      if (entry.conta?.trim()) set.add(entry.conta.trim());
    });
    return Array.from(set);
  }, [allClientCashEntries]);

  // Strictly isolated per-company bills
  const billTipo = mode === 'contas_receber' ? 'receber' : 'pagar';
  const allCompanyBillsOfType = useMemo(
    () => filterClientBills(state.clientFinancialBills, client.id, billTipo, 'todos', today),
    [state.clientFinancialBills, client.id, billTipo, today],
  );
  const visibleBills = useMemo(() => {
    const all = allCompanyBillsOfType;
    return all.filter((bill) => {
      const st = getBillStatus(bill, today);
      if (billStatusFilter === 'aberto') return st === 'aberto' || st === 'parcial' || st === 'vencido';
      if (billStatusFilter === 'vencido') return st === 'vencido';
      if (billStatusFilter === 'quitado') return st === 'quitado';
      return true;
    });
  }, [allCompanyBillsOfType, billStatusFilter, today]);

  const billSummary = useMemo(() => {
    let totalAberto = 0;
    let totalVencido = 0;
    let totalQuitado = 0;
    let qtdAberto = 0;
    let qtdVencido = 0;
    let qtdQuitado = 0;

    for (const bill of allCompanyBillsOfType) {
      const st = getBillStatus(bill, today);
      if (st === 'cancelado') continue;
      const paid = getBillPaidAmount(bill);
      const rem = getBillRemainingAmount(bill);
      if (paid > 0) {
        totalQuitado += paid;
      }
      if (st === 'quitado') {
        qtdQuitado += 1;
      } else if (rem > 0) {
        totalAberto += rem;
        qtdAberto += 1;
        if (st === 'vencido') {
          totalVencido += rem;
          qtdVencido += 1;
        }
      }
    }

    return {
      totalAberto: Number(totalAberto.toFixed(2)),
      totalVencido: Number(totalVencido.toFixed(2)),
      totalQuitado: Number(totalQuitado.toFixed(2)),
      qtdAberto,
      qtdVencido,
      qtdQuitado,
    };
  }, [allCompanyBillsOfType, today]);

  // Live intercompany resolution preview while filling Add Bill form
  const matchedCounterpartCompany = useMemo(() => {
    const matchedCustomer =
      billTipo === 'receber'
        ? companyCustomers.find(
            (c) => c.nome.trim().toLowerCase() === billParty.trim().toLowerCase(),
          )
        : undefined;
    const matchedSupplier =
      billTipo === 'pagar'
        ? companySuppliers.find(
            (s) => s.razaoSocial.trim().toLowerCase() === billParty.trim().toLowerCase(),
          )
        : undefined;
    const effectiveDoc =
      billPartyDoc.trim() ||
      matchedCustomer?.documento ||
      matchedSupplier?.documento ||
      '';
    return resolveRegisteredCounterpartCompany(companyDirectory, client.id, {
      contraparteEmpresaId: billIntercompanyId || undefined,
      contraparteDoc: effectiveDoc || undefined,
      contraparteNome: billParty.trim() || undefined,
    });
  }, [
    billTipo,
    companyCustomers,
    companySuppliers,
    billParty,
    billPartyDoc,
    billIntercompanyId,
    companyDirectory,
    client.id,
  ]);

  const resetCashForm = (nextTipo: BookkeepingType) => {
    setEditingCashId(null);
    setCashTipo(nextTipo);
    setCashData(today);
    setCashCompetencia(cashMonth || currentMonth);
    setCashStatus('efetivado');
    setCashCategoria(CLIENT_CASH_CATEGORIES[nextTipo][0]);
    setCashCentroCusto(CLIENT_COST_CENTERS[0]);
    setCashDescricao('');
    setCashContraparte('');
    setCashContraparteDoc('');
    setCashConta(CLIENT_CASH_ACCOUNTS[0]);
    setCashValor('');
    setCashForma(PAYMENT_METHODS[0]);
    setCashDocRef('');
    setCashRecorrencia('unico');
    setCashTags('');
    setCashObservacoes('');
    setCashAnexoFile(null);
    setCashAnexoExistente(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const handleCashTipoChange = (nextTipo: BookkeepingType) => {
    setCashTipo(nextTipo);
    const categories: readonly string[] = CLIENT_CASH_CATEGORIES[nextTipo];
    if (!categories.includes(cashCategoria)) {
      setCashCategoria(categories[0]);
    }
  };

  const handleOpenCashAction = (nextTipo: BookkeepingType) => {
    if (showCashForm && !editingCashId && cashTipo === nextTipo) {
      setShowCashForm(false);
      return;
    }
    resetCashForm(nextTipo);
    setShowCashForm(true);
  };

  const handleEditCashEntry = (entry: BookkeepingEntry) => {
    if (!effectiveCanEdit || entry.cli !== client.id) return;
    setEditingCashId(entry.id);
    setCashTipo(entry.tipo);
    setCashData(entry.data);
    setCashCompetencia(entry.competencia || entry.data.slice(0, 7));
    setCashStatus(entry.status || 'efetivado');
    setCashCategoria(entry.categoria || CLIENT_CASH_CATEGORIES[entry.tipo][0]);
    setCashCentroCusto(entry.centroCusto || CLIENT_COST_CENTERS[0]);
    setCashDescricao(entry.descricao);
    setCashContraparte(entry.contraparte || '');
    setCashContraparteDoc(entry.contraparteDoc || '');
    setCashConta(entry.conta || CLIENT_CASH_ACCOUNTS[0]);
    setCashValor(String(entry.valor));
    setCashForma(entry.forma || PAYMENT_METHODS[0]);
    setCashDocRef(entry.documentoRef || '');
    setCashRecorrencia(entry.recorrencia || 'unico');
    setCashTags(entry.tags || '');
    setCashObservacoes(entry.observacoes || '');
    setCashAnexoFile(null);
    setCashAnexoExistente(
      entry.anexoNome
        ? { aid: entry.anexoAid, nome: entry.anexoNome, url: entry.anexoUrl }
        : null,
    );
    if (fileInputRef.current) fileInputRef.current.value = '';
    setShowCashForm(true);
  };

  const handleAttachFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0] || null;
    setCashAnexoFile(file);
  };

  const handleSaveCashEntry = async (e: FormEvent) => {
    e.preventDefault();
    if (!onUpdateState || savingCash) return;
    const desc = cashDescricao.trim();
    const numericValue = Number(cashValor.replace(',', '.'));
    if (!desc) {
      onNotify('Informe uma descrição para o lançamento.');
      return;
    }
    if (!Number.isFinite(numericValue) || numericValue <= 0) {
      onNotify('Informe um valor válido maior que zero.');
      return;
    }
    if (!cashData) {
      onNotify('Informe a data da movimentação.');
      return;
    }

    setSavingCash(true);
    try {
      let anexoAid = cashAnexoExistente?.aid;
      let anexoNome = cashAnexoExistente?.nome;
      let anexoUrl = cashAnexoExistente?.url;

      if (cashAnexoFile) {
        const nextAid = `cash-${uid()}`;
        const stored = await storeUploadedBlob(nextAid, cashAnexoFile);
        anexoAid = stored.aid;
        anexoNome = cashAnexoFile.name;
        anexoUrl = stored.url;
      }

      const payload: Omit<BookkeepingEntry, 'id' | 'cli'> = {
        data: cashData,
        competencia: cashCompetencia || cashData.slice(0, 7),
        tipo: cashTipo,
        status: cashStatus,
        categoria: cashCategoria || (cashTipo === 'entrada' ? 'Outras Entradas' : 'Outras Saídas'),
        centroCusto: cashCentroCusto || undefined,
        descricao: desc,
        contraparte: cashContraparte.trim() || undefined,
        contraparteDoc: cashContraparteDoc.trim() || undefined,
        conta: cashConta || undefined,
        documentoRef: cashDocRef.trim() || undefined,
        forma: cashForma,
        recorrencia: cashRecorrencia,
        tags: cashTags.trim() || undefined,
        valor: Number(numericValue.toFixed(2)),
        origem: 'empresa',
        observacoes: cashObservacoes.trim() || undefined,
        anexoAid,
        anexoNome,
        anexoUrl,
      };

      if (editingCashId) {
        onUpdateState(
          (prev) => ({
            ...prev,
            bookkeepingEntries: (prev.bookkeepingEntries || []).map((item) =>
              item.id === editingCashId && item.cli === client.id
                ? { ...item, ...payload }
                : item,
            ),
          }),
          `Atualizou lançamento no Fluxo de Caixa (${client.nome}: ${desc} — ${brl(payload.valor)})`,
        );
        onNotify('Lançamento atualizado no Fluxo de Caixa.', true);
      } else {
        const newEntry: BookkeepingEntry = {
          id: uid(),
          cli: client.id,
          ...payload,
        };
        onUpdateState(
          (prev) => ({
            ...prev,
            bookkeepingEntries: [newEntry, ...(prev.bookkeepingEntries || [])],
          }),
          `Registrou ${cashTipo === 'entrada' ? 'entrada' : 'saída'} no Fluxo de Caixa (${client.nome}: ${desc} — ${brl(newEntry.valor)})`,
        );
        onNotify(
          `${cashTipo === 'entrada' ? 'Entrada' : 'Saída'} registrada no Fluxo de Caixa da empresa.`,
          true,
        );
      }

      if (cashMonth && !cashData.startsWith(cashMonth)) {
        setCashMonth(cashData.slice(0, 7));
      }
      resetCashForm(cashTipo);
      setShowCashForm(false);
    } catch {
      onNotify('Não foi possível salvar o comprovante anexado. Tente novamente.');
    } finally {
      setSavingCash(false);
    }
  };

  const handleOpenCashEntryReceipt = (
    entry: BookkeepingEntry,
    justSettled = false,
    overrideSettledBy?: string,
  ) => {
    const settledBy = (overrideSettledBy || entry.baixadoPor || '').trim() || undefined;
    const pseudoBill: ClientFinancialBill = {
      id: entry.billId || entry.id,
      cli: client.id,
      tipo: entry.tipo === 'saida' ? 'pagar' : 'receber',
      descricao: entry.descricao,
      contraparte: entry.contraparte,
      contraparteDoc: entry.contraparteDoc,
      categoria: entry.categoria,
      valor: entry.valor,
      valorPago: entry.valor,
      vencimento: entry.data,
      pagoEm: entry.data,
      formaPagamento: entry.forma || 'Pix',
      documentoRef: entry.documentoRef,
      observacoes: entry.observacoes,
      baixadoPor: settledBy,
      baixadoEmIso: entry.baixadoEmIso,
    };
    const ctx = buildSettlementReceiptContextFromPortalBill(state, pseudoBill, client, {
      date: entry.data,
      forma: entry.forma || 'Pix',
      notes: entry.observacoes,
      settledBy,
      amount: entry.valor,
      originalAmount: entry.valor,
      remainingAfter: 0,
    });
    setPortalReceiptModal({ context: ctx, justSettled });
  };

  const handleToggleCashStatus = (entry: BookkeepingEntry) => {
    if (!onUpdateState || !effectiveCanEdit || entry.cli !== client.id) return;
    const isSettling = (entry.status || 'efetivado') === 'previsto';
    const nextStatus: BookkeepingStatus = isSettling ? 'efetivado' : 'previsto';
    const nowIso = new Date().toISOString();
    onUpdateState(
      (prev) => ({
        ...prev,
        bookkeepingEntries: (prev.bookkeepingEntries || []).map((item) =>
          item.id === entry.id && item.cli === client.id
            ? {
                ...item,
                status: nextStatus,
                ...(isSettling
                  ? { baixadoPor: effectiveActorName, baixadoEmIso: nowIso }
                  : { baixadoPor: undefined, baixadoEmIso: undefined }),
              }
            : item,
        ),
      }),
      isSettling
        ? `Confirmou baixa no Fluxo de Caixa (${client.nome}: ${entry.descricao} — ${brl(entry.valor)}) por ${effectiveActorName}`
        : `Moveu lançamento para previsto no Fluxo de Caixa (${client.nome}: ${entry.descricao})`,
    );
    if (isSettling) {
      onNotify(
        `Baixa confirmada por ${effectiveActorName} no Fluxo de Caixa. Recibo disponível para visualização.`,
        true,
      );
      handleOpenCashEntryReceipt(
        {
          ...entry,
          status: 'efetivado',
          baixadoPor: effectiveActorName,
          baixadoEmIso: nowIso,
        },
        true,
        effectiveActorName,
      );
    } else {
      onNotify('Lançamento movido para previsto/agendado.', true);
    }
  };

  const handlePreviewCashAttachment = (entry: BookkeepingEntry) => {
    if (!entry.anexoNome) return;
    if (onPreviewFile) {
      onPreviewFile({
        mode: 'preview',
        name: entry.anexoNome,
        aid: entry.anexoAid,
        url: entry.anexoUrl || '',
      });
      return;
    }
    void handleDownloadCashAttachment(entry);
  };

  const handleDownloadCashAttachment = async (entry: BookkeepingEntry) => {
    if (!entry.anexoNome) return;
    try {
      await downloadDocumentWithRecovery(state, {
        name: entry.anexoNome,
        aid: entry.anexoAid,
        url: entry.anexoUrl,
      });
    } catch {
      onNotify('Não foi possível baixar o comprovante anexado.');
    }
  };

  const handleDeleteCashEntry = async (entry: BookkeepingEntry) => {
    if (!onUpdateState || entry.cli !== client.id) return;
    const confirmed = await confirmDelete({
      entityKind: entry.tipo === 'entrada' ? 'entrada de caixa' : 'saída de caixa',
      entityName: entry.descricao,
      amount: entry.valor,
      extraDetail: `Empresa: ${client.nome}.`,
    });
    if (!confirmed) return;
    onUpdateState(
      (prev) => ({
        ...prev,
        bookkeepingEntries: (prev.bookkeepingEntries || []).filter(
          (item) => !(item.id === entry.id && item.cli === client.id),
        ),
      }),
      `Excluiu lançamento de caixa (${client.nome}: ${entry.descricao} — ${brl(entry.valor)})`,
    );
    onNotify('Movimentação removida.', true);
  };

  const resetBillForm = () => {
    setEditingBillId(null);
    setBillDesc('');
    setBillParty('');
    setBillPartyDoc('');
    setBillIntercompanyId('');
    setBillCategory(CLIENT_BILL_CATEGORIES[billTipo][0]);
    setBillDue(today);
    setBillValue('');
    setBillMethod(PAYMENT_METHODS[0]);
    setBillDocRef('');
    setBillObs('');
  };

  const resolveBillSettledBy = (bill: ClientFinancialBill): string | undefined => {
    const settlements = getBillSettlements(bill);
    const last = settlements[settlements.length - 1];
    return (last?.baixadoPor || bill.baixadoPor || '').trim() || undefined;
  };

  const resolveBillContact = (
    bill: ClientFinancialBill,
  ): { phone?: string; email?: string } => {
    if (bill.id.startsWith(SYNCED_APEX_RECEIVABLE_CLIENT_PAYABLE_PREFIX)) {
      return {
        phone: state.config.prest.contato || undefined,
        email: state.config.prest.email || undefined,
      };
    }
    if (bill.contraparteEmpresaId) {
      const comp = companyDirectory.find((c) => c.id === bill.contraparteEmpresaId);
      if (comp) return { phone: comp.tel, email: comp.email };
    }
    const partyLower = (bill.contraparte || '').trim().toLowerCase();
    if (bill.tipo === 'receber') {
      const cust = companyCustomers.find(
        (c) =>
          (bill.contraparteClienteId && c.id === bill.contraparteClienteId) ||
          (partyLower && c.nome.trim().toLowerCase() === partyLower),
      );
      if (cust) return { phone: cust.telefone, email: cust.email };
    } else {
      const supp = companySuppliers.find(
        (s) =>
          (bill.contraparteFornecedorId && s.id === bill.contraparteFornecedorId) ||
          (partyLower && s.razaoSocial.trim().toLowerCase() === partyLower),
      );
      if (supp) return { phone: supp.telefone, email: supp.email };
    }
    const dirMatch = companyDirectory.find(
      (c) => partyLower && c.nome.trim().toLowerCase() === partyLower,
    );
    if (dirMatch) return { phone: dirMatch.tel, email: dirMatch.email };
    return {};
  };

  const handleEditBill = (bill: ClientFinancialBill) => {
    if (!effectiveCanEdit || bill.cli !== client.id) return;
    setEditingBillId(bill.id);
    setBillDesc(bill.descricao);
    setBillParty(bill.contraparte || '');
    setBillPartyDoc(bill.contraparteDoc || '');
    setBillIntercompanyId(bill.contraparteEmpresaId || '');
    setBillCategory(bill.categoria || CLIENT_BILL_CATEGORIES[billTipo][0]);
    setBillDue(bill.vencimento);
    setBillValue(String(bill.valor));
    setBillMethod(bill.formaPagamento || PAYMENT_METHODS[0]);
    setBillDocRef(bill.documentoRef || '');
    setBillObs(bill.observacoes || '');
    setShowBillForm(true);
  };

  const buildPortalBillPdf = (bill: ClientFinancialBill) => {
    const status = getBillStatus(bill, today);
    const paidAmt = getBillPaidAmount(bill);
    const remAmt = getBillRemainingAmount(bill);
    const settledBy = resolveBillSettledBy(bill);
    const statusText =
      status === 'cancelado'
        ? 'Cancelada'
        : status === 'quitado'
          ? bill.tipo === 'pagar'
            ? 'Paga'
            : 'Recebida'
          : status === 'parcial'
            ? 'Parcialmente baixada'
            : status === 'vencido'
              ? 'Vencida'
              : 'Em aberto';
    return generateFinancialTitlePdf({
      direction: bill.tipo,
      companyName: client.nome,
      companyDoc: client.doc,
      companyContact: [client.tel, client.email].filter(Boolean).join(' · ') || undefined,
      counterpartyName:
        bill.contraparte ||
        (bill.tipo === 'pagar' ? 'Fornecedor / Beneficiário' : 'Cliente / Pagador'),
      counterpartyDoc: bill.contraparteDoc,
      description: bill.descricao,
      category: bill.categoria,
      documentoRef: bill.documentoRef,
      dueDate: bill.vencimento,
      totalAmount: bill.valor,
      paidAmount: paidAmt,
      remainingAmount: remAmt,
      statusLabel: statusText,
      paymentMethod: bill.formaPagamento,
      pixType: bill.tipo === 'receber' ? client.pixTipo || state.config.prest.pixTipo : undefined,
      pixKey:
        bill.tipo === 'receber'
          ? client.pixChave || (isSelfOfficeClient(client) ? state.config.prest.pixChave : undefined)
          : undefined,
      notes: bill.observacoes,
      settledBy,
      settledDate: bill.pagoEm,
    });
  };

  const handlePreviewBillPdf = async (bill: ClientFinancialBill) => {
    try {
      const { blob, filename } = buildPortalBillPdf(bill);
      const url = URL.createObjectURL(blob);
      if (onPreviewFile) {
        onPreviewFile({ mode: 'preview', name: filename, url, blob });
      } else {
        await triggerDownload(filename, blob);
      }
    } catch {
      onNotify('Não foi possível gerar o PDF do lançamento.');
    }
  };

  const handleDownloadBillPdf = async (bill: ClientFinancialBill) => {
    try {
      const { blob, filename } = buildPortalBillPdf(bill);
      await triggerDownload(filename, blob);
    } catch {
      onNotify('Não foi possível baixar o PDF do lançamento.');
    }
  };

  const handleOpenSendBillModal = (bill: ClientFinancialBill) => {
    const status = getBillStatus(bill, today);
    const paidAmt = getBillPaidAmount(bill);
    const remAmt = getBillRemainingAmount(bill);
    const settledBy = resolveBillSettledBy(bill);
    const contact = resolveBillContact(bill);
    const isSettled = status === 'quitado' || paidAmt > 0;
    const statusText =
      status === 'cancelado'
        ? 'Cancelada'
        : status === 'quitado'
          ? bill.tipo === 'pagar'
            ? `Paga (${formatDate(bill.pagoEm || '')})`
            : `Recebida (${formatDate(bill.pagoEm || '')})`
          : status === 'parcial'
            ? `Parcial (${brl(paidAmt)} de ${brl(bill.valor)})`
            : status === 'vencido'
              ? 'Vencida'
              : 'Em aberto';

    setSendModalPayload({
      kind: status === 'quitado' ? 'recibo' : bill.tipo === 'receber' ? 'cobranca' : 'pagamento',
      title:
        status === 'quitado'
          ? bill.tipo === 'pagar'
            ? 'Recibo de Conta Paga'
            : 'Recibo de Recebimento'
          : bill.tipo === 'receber'
            ? 'Conta a Receber'
            : 'Conta a Pagar',
      companyName: client.nome,
      counterpartyName:
        bill.contraparte ||
        (bill.tipo === 'pagar' ? 'Fornecedor / Beneficiário' : 'Cliente / Pagador'),
      counterpartyPhone: contact.phone,
      counterpartyEmail: contact.email,
      description: bill.descricao,
      amount: bill.valor,
      paidAmount: paidAmt,
      remainingAmount: remAmt,
      dueDate: bill.vencimento,
      paidDate: bill.pagoEm,
      statusLabel: statusText,
      forma: bill.formaPagamento,
      documentoRef: bill.documentoRef,
      pixKey:
        bill.tipo === 'receber'
          ? client.pixChave || (isSelfOfficeClient(client) ? state.config.prest.pixChave : undefined)
          : undefined,
      pixType: bill.tipo === 'receber' ? client.pixTipo || state.config.prest.pixTipo : undefined,
      settledBy,
      onPreviewPdf: async () => {
        if (isSettled) {
          const ctx = buildSettlementReceiptContextFromPortalBill(state, bill, client);
          const res = await generateSettlementReceiptPdf(state, ctx);
          const url = URL.createObjectURL(res.blob);
          if (onPreviewFile) onPreviewFile({ mode: 'preview', name: res.filename, url, blob: res.blob });
          else await triggerDownload(res.filename, res.blob);
          return;
        }
        await handlePreviewBillPdf(bill);
      },
      onDownloadPdf: async () => {
        if (isSettled) {
          const ctx = buildSettlementReceiptContextFromPortalBill(state, bill, client);
          const res = await generateSettlementReceiptPdf(state, ctx);
          await triggerDownload(res.filename, res.blob);
          return;
        }
        await handleDownloadBillPdf(bill);
      },
    });
  };

  const handleSaveBill = (e: FormEvent) => {
    e.preventDefault();
    if (!onUpdateState) return;
    const desc = billDesc.trim();
    const numericValue = Number(billValue.replace(',', '.'));
    if (!desc) {
      onNotify('Informe a descrição da conta.');
      return;
    }
    if (!Number.isFinite(numericValue) || numericValue <= 0) {
      onNotify('Informe um valor válido maior que zero.');
      return;
    }
    if (!billDue) {
      onNotify('Informe a data de vencimento.');
      return;
    }

    const categories = CLIENT_BILL_CATEGORIES[billTipo];
    const resolvedCategory = categories.includes(billCategory) ? billCategory : categories[0];

    const matchedCustomer =
      billTipo === 'receber'
        ? companyCustomers.find(
            (c) => c.nome.trim().toLowerCase() === billParty.trim().toLowerCase(),
          )
        : undefined;
    const matchedSupplier =
      billTipo === 'pagar'
        ? companySuppliers.find(
            (s) => s.razaoSocial.trim().toLowerCase() === billParty.trim().toLowerCase(),
          )
        : undefined;
    const effectiveDoc =
      billPartyDoc.trim() ||
      matchedCustomer?.documento ||
      matchedSupplier?.documento ||
      matchedCounterpartCompany?.doc ||
      undefined;
    const effectivePartyName =
      billParty.trim() || matchedCounterpartCompany?.nome || undefined;

    if (editingBillId) {
      const updateInput = {
        billId: editingBillId,
        descricao: desc,
        valor: Number(numericValue.toFixed(2)),
        vencimento: billDue,
        categoria: resolvedCategory,
        contraparte: effectivePartyName,
        contraparteDoc: effectiveDoc,
        formaPagamento: billMethod,
        documentoRef: billDocRef.trim() || undefined,
        observacoes: billObs.trim() || undefined,
        refToday: today,
      };
      const previewEdit = updateBillWithIntercompanySync(
        { clientFinancialBills: state.clientFinancialBills },
        updateInput,
      );
      if (!previewEdit.ok) {
        onNotify(previewEdit.error);
        return;
      }
      const isMirroredLedgerBill = isLedgerMirroredPortalBillId(editingBillId);
      onUpdateState(
        (prev) => {
          const res = updateBillWithIntercompanySync(prev, updateInput);
          if (!res.ok) return prev;
          return {
            ...prev,
            clientFinancialBills: res.nextBills,
            l: isMirroredLedgerBill
              ? propagatePortalBillEditToLedger(prev.l, res.updatedBill)
              : prev.l,
          };
        },
        `Editou conta a ${billTipo} (${client.nome}: ${desc} — ${brl(numericValue)})`,
      );
      resetBillForm();
      setShowBillForm(false);
      onNotify('Conta atualizada com sucesso.', true);
      return;
    }

    const billInput = {
      cli: client.id,
      tipo: (billTipo === 'receber' ? 'receber' : 'pagar') as 'pagar' | 'receber',
      descricao: desc,
      contraparte: effectivePartyName,
      contraparteDoc: effectiveDoc,
      contraparteClienteId: matchedCustomer?.id,
      contraparteFornecedorId: matchedSupplier?.id,
      contraparteEmpresaId: billIntercompanyId || matchedCounterpartCompany?.id,
      categoria: resolvedCategory,
      valor: Number(numericValue.toFixed(2)),
      vencimento: billDue,
      formaPagamento: billMethod,
      documentoRef: billDocRef.trim() || undefined,
      observacoes: billObs.trim() || undefined,
      criadoPor: effectiveActorName,
      refToday: today,
    };

    const previewSync = createBillWithIntercompanySync(
      { c: companyDirectory, clientFinancialBills: state.clientFinancialBills },
      billInput,
    );

    if (!previewSync.ok) {
      onNotify(previewSync.error);
      return;
    }

    const opId = previewSync.primaryBill.intercompanyOpId;

    onUpdateState(
      (prev) => {
        const res = createBillWithIntercompanySync(prev, billInput);
        if (!res.ok) return prev;
        return {
          ...prev,
          clientFinancialBills: res.nextBills,
        };
      },
      previewSync.mirroredBill && previewSync.counterpartCompany
        ? `Lançou conta a ${billTipo} (${client.nome}: ${desc} — ${brl(numericValue)}) com integração interempresa automática em ${previewSync.counterpartCompany.nome} (${opId})`
        : `Cadastrou conta a ${billTipo} (${client.nome}: ${desc} — ${brl(numericValue)})`,
    );

    resetBillForm();
    setShowBillForm(false);

    if (previewSync.mirroredBill && previewSync.counterpartCompany) {
      onNotify(
        `Conta cadastrada e integrada automaticamente com ${previewSync.counterpartCompany.nome} (${
          billTipo === 'receber' ? 'Contas a Pagar' : 'Contas a Receber'
        } gerada · ${opId}).`,
        true,
      );
    } else {
      onNotify(
        billTipo === 'pagar'
          ? 'Conta a pagar cadastrada para esta empresa.'
          : 'Conta a receber cadastrada para esta empresa.',
        true,
      );
    }
  };

  const openPortalBillSettleModal = (bill: ClientFinancialBill) => {
    const remaining = getBillRemainingAmount(bill);
    setSettleBillAmount(remaining.toFixed(2));
    setSettleBillDate(today);
    setSettleBillMethod(bill.formaPagamento || PAYMENT_METHODS[0]);
    setSettleBillNotes(bill.observacoes || '');
    setSettleBillGenerateReceipt(true);
    setSettleBillConfirmStep(false);
    const hasManual = Boolean(resolveCompanyManualSignature(client, state.config.prest));
    setSettleBillSigning({
      useManualSignature: hasManual,
      useDigitalCertificate: false,
      certificateId: '',
    });
    setSettleBillTarget(bill);
  };

  const openPortalBillReceiptModal = (bill: ClientFinancialBill) => {
    const ctx = buildSettlementReceiptContextFromPortalBill(state, bill, client);
    setPortalReceiptModal({ context: ctx, justSettled: false });
  };

  const handleRequestPortalBillSettleConfirm = (e: FormEvent) => {
    e.preventDefault();
    if (!settleBillTarget) return;
    const remaining = getBillRemainingAmount(settleBillTarget);
    const parsedAmount = Number(settleBillAmount.replace(',', '.'));
    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      onNotify('Informe um valor válido maior que zero para a baixa.');
      return;
    }
    if (parsedAmount > remaining + 0.01) {
      onNotify(`O valor da baixa não pode exceder o saldo restante (${brl(remaining)}).`);
      return;
    }
    if (!settleBillDate) {
      onNotify('Informe a data da baixa.');
      return;
    }
    setSettleBillConfirmStep(true);
  };

  const handleExecuteConfirmedPortalBillSettle = () => {
    if (!onUpdateState || !settleBillTarget || settleBillTarget.cli !== client.id) return;
    const bill = settleBillTarget;
    const remaining = getBillRemainingAmount(bill);
    const parsedAmount = Number(settleBillAmount.replace(',', '.'));
    const effectiveAmount = Math.min(
      remaining,
      Number.isFinite(parsedAmount) && parsedAmount > 0 ? Number(parsedAmount.toFixed(2)) : remaining,
    );
    const remainingAfter = Math.max(0, Number((remaining - effectiveAmount).toFixed(2)));
    const isFullSettlement = effectiveAmount >= remaining - 0.009;
    const isApexSelfLedgerMirror = bill.id.startsWith(SYNCED_LEDGER_PORTAL_BILL_PREFIX);
    const isAnyLedgerMirror = isLedgerMirroredPortalBillId(bill.id);
    const shouldSyncCash = canSyncCashFlow && syncToCashOnSettle && !isApexSelfLedgerMirror;
    const nowIso = new Date().toISOString();
    const receiptNumber = settleBillGenerateReceipt
      ? resolveNextPortalReceiptNumber(state, client.id, settleBillDate)
      : undefined;
    const receiptBillForAmount: ClientFinancialBill = {
      ...bill,
      pagoEm: settleBillDate,
      formaPagamento: settleBillMethod,
      observacoes: settleBillNotes.trim() || bill.observacoes,
      baixadoPor: effectiveActorName,
      baixadoEmIso: nowIso,
      ...(receiptNumber ? { reciboNumero: receiptNumber } : {}),
    };
    const createdClientReceipt =
      receiptNumber
        ? buildClientReceiptFromPortalBill(receiptBillForAmount, client, receiptNumber, {
            date: settleBillDate,
            forma: settleBillMethod,
            notes: settleBillNotes,
            valor: effectiveAmount,
          })
        : null;

    let syncedCounterpartFlag = Boolean(bill.linkedBillId || isAnyLedgerMirror);

    onUpdateState(
      (prev) => {
        const res = settleBillWithSync(prev, {
          billId: bill.id,
          amount: effectiveAmount,
          settledDate: settleBillDate,
          forma: settleBillMethod,
          obs: settleBillNotes.trim() || undefined,
          syncCashFlow: shouldSyncCash,
          reciboNumero: receiptNumber,
          reciboId: createdClientReceipt?.id,
          baixadoPor: effectiveActorName,
          baixadoEmIso: nowIso,
          refToday: today,
        });
        if (!res.ok) return prev;
        syncedCounterpartFlag = Boolean(res.updatedCounterpartBill || isAnyLedgerMirror);
        const nextLedger = isAnyLedgerMirror
          ? propagatePortalBillSettlementToLedger(prev.l, bill, settleBillDate, {
              amount: effectiveAmount,
              forma: settleBillMethod,
              notes: settleBillNotes.trim() || undefined,
              receiptNumber,
              baixadoPor: effectiveActorName,
              baixadoEmIso: nowIso,
            })
          : prev.l;

        const nextClientReceipts =
          createdClientReceipt && bill.tipo === 'receber'
            ? [createdClientReceipt, ...(prev.clientIssuedReceipts || [])]
            : prev.clientIssuedReceipts;

        return {
          ...prev,
          clientFinancialBills: res.nextBills,
          bookkeepingEntries: res.nextBookkeepingEntries,
          l: nextLedger,
          clientIssuedReceipts: nextClientReceipts,
        };
      },
      `Confirmou baixa ${isFullSettlement ? 'total' : 'parcial'} de ${brl(effectiveAmount)} em conta a ${bill.tipo} (${client.nome}: ${bill.descricao}${
        bill.intercompanyOpId ? ` · Interempresa ${bill.intercompanyOpId}` : ''
      }${receiptNumber ? ` · Recibo ${receiptNumber}` : ''}) por ${effectiveActorName}`,
    );

    const shouldOpenReceipt = settleBillGenerateReceipt;
    const savedSelection = { ...settleBillSigning };
    setSettleBillTarget(null);
    setSettleBillConfirmStep(false);

    if (shouldOpenReceipt) {
      const ctx = buildSettlementReceiptContextFromPortalBill(state, receiptBillForAmount, client, {
        date: settleBillDate,
        forma: settleBillMethod,
        notes: settleBillNotes,
        receiptNumber,
        settledBy: effectiveActorName,
        amount: effectiveAmount,
        originalAmount: bill.valor,
        remainingAfter,
      });
      setPortalReceiptModal({
        context: ctx,
        justSettled: true,
        initialSelection: savedSelection,
      });
    }

    onNotify(
      syncedCounterpartFlag
        ? `${bill.tipo === 'receber' ? 'Recebimento' : 'Pagamento'} ${
            isFullSettlement ? 'total' : 'parcial'
          } (${brl(effectiveAmount)}) confirmado por ${effectiveActorName}, refletido no Fluxo de Caixa e sincronizado com a contraparte.`
        : shouldSyncCash || isAnyLedgerMirror || isSelfOfficeClient(client)
          ? `${bill.tipo === 'receber' ? 'Recebimento' : 'Pagamento'} ${
              isFullSettlement ? 'total' : 'parcial'
            } (${brl(effectiveAmount)}) confirmado por ${effectiveActorName} e integrado ao Fluxo de Caixa.`
          : `${bill.tipo === 'receber' ? 'Recebimento' : 'Pagamento'} (${brl(effectiveAmount)}) confirmado por ${effectiveActorName}.`,
      true,
    );
  };

  const handleReverseBillSettlement = async (bill: ClientFinancialBill) => {
    if (!onUpdateState || bill.cli !== client.id) return;
    const paidAmount = getBillPaidAmount(bill);
    if (paidAmount <= 0) return;

    const isAnyLedgerMirror = isLedgerMirroredPortalBillId(bill.id);
    const confirmedReopen = await confirmAction({
      title: 'Confirmar estorno de baixa?',
      description: `Os lançamentos realizados de "${bill.descricao}" (${client.nome}) serão estornados e o saldo voltará para Em aberto.`,
      amount: paidAmount,
      warningNote:
        bill.linkedBillId || isAnyLedgerMirror
          ? 'Esta conta possui integração interempresa / APEX: o estorno também será sincronizado na empresa contraparte e nos respectivos Fluxos de Caixa.'
          : 'Os lançamentos correspondentes no Fluxo de Caixa serão removidos sem duplicidade.',
      confirmLabel: 'Sim, estornar baixa',
      cancelLabel: 'Cancelar',
      tone: 'warning',
    });
    if (!confirmedReopen) return;

    onUpdateState(
      (prev) => {
        const res = reverseBillSettlementWithSync(prev, {
          billId: bill.id,
          refToday: today,
        });
        if (!res.ok) return prev;
        const nextLedger = isAnyLedgerMirror
          ? propagatePortalBillSettlementToLedger(prev.l, bill, null)
          : prev.l;
        return {
          ...prev,
          clientFinancialBills: res.nextBills,
          bookkeepingEntries: res.nextBookkeepingEntries,
          l: nextLedger,
        };
      },
      `Estornou baixa da conta a ${bill.tipo} (${client.nome}: ${bill.descricao}${
        bill.intercompanyOpId ? ` · Interempresa ${bill.intercompanyOpId}` : ''
      })`,
    );

    onNotify(
      bill.linkedBillId || isAnyLedgerMirror
        ? 'Baixa estornada e sincronizada com a contraparte e Fluxo de Caixa.'
        : 'Baixa estornada e título reaberto com sucesso.',
      true,
    );
  };

  const handleCancelBill = async (bill: ClientFinancialBill) => {
    if (!onUpdateState || bill.cli !== client.id || bill.canceladoEm) return;
    const confirmedCancel = await confirmAction({
      title: 'Cancelar este lançamento financeiro?',
      description: `A conta "${bill.descricao}" (${client.nome}) será marcada como Cancelada, preservando o histórico para auditoria.`,
      amount: bill.valor,
      warningNote: bill.linkedBillId
        ? 'Como esta operação é interempresa, o título correspondente na empresa contraparte também será cancelado e eventuais baixas serão estornadas.'
        : 'Eventuais valores já baixados no Fluxo de Caixa serão estornados automaticamente.',
      confirmLabel: 'Sim, cancelar lançamento',
      cancelLabel: 'Voltar',
      tone: 'danger',
    });
    if (!confirmedCancel) return;

    onUpdateState(
      (prev) => {
        const res = cancelBillWithSync(prev, {
          billId: bill.id,
          reason: `Cancelado por ${effectiveActorName}`,
          refToday: today,
        });
        if (!res.ok) return prev;
        return {
          ...prev,
          clientFinancialBills: res.nextBills,
          bookkeepingEntries: res.nextBookkeepingEntries,
        };
      },
      `Cancelou conta a ${bill.tipo} (${client.nome}: ${bill.descricao}${
        bill.intercompanyOpId ? ` · Interempresa ${bill.intercompanyOpId}` : ''
      })`,
    );

    onNotify(
      bill.linkedBillId
        ? 'Lançamento cancelado e sincronizado com a empresa contraparte.'
        : 'Lançamento cancelado com preservação do histórico.',
      true,
    );
  };

  const handleDeleteBill = async (bill: ClientFinancialBill) => {
    if (!onUpdateState || bill.cli !== client.id) return;
    const isAnyLedgerMirror = isLedgerMirroredPortalBillId(bill.id);
    const confirmed = await confirmDelete({
      entityKind: bill.tipo === 'receber' ? 'conta a receber' : 'conta a pagar',
      entityName: bill.descricao,
      amount: bill.valor,
      extraDetail: bill.linkedBillId
        ? `Empresa: ${client.nome}. Este título possui vínculo interempresa; a exclusão removerá também o espelho na empresa contraparte.`
        : isAnyLedgerMirror
          ? `Empresa: ${client.nome}. Este lançamento está integrado ao Financeiro Administrativo e também será removido de lá.`
          : `Empresa: ${client.nome}.`,
    });
    if (!confirmed) return;
    const sourceLedgerId = extractSourceLedgerIdFromPortalBill(bill.id) || '';
    const linkedCashIds = new Set<string>(
      [
        bill.cashEntryId,
        ...(bill.baixas || []).map((b) => b.cashEntryId),
      ].filter((id): id is string => Boolean(id)),
    );
    onUpdateState(
      (prev) => {
        const counterpartBill = bill.linkedBillId
          ? (prev.clientFinancialBills || []).find((b) => b.id === bill.linkedBillId)
          : undefined;
        if (counterpartBill) {
          if (counterpartBill.cashEntryId) linkedCashIds.add(counterpartBill.cashEntryId);
          (counterpartBill.baixas || []).forEach((b) => {
            if (b.cashEntryId) linkedCashIds.add(b.cashEntryId);
          });
        }
        return {
          ...prev,
          l: sourceLedgerId
            ? prev.l.filter(
                (entry) => entry.id !== sourceLedgerId && entry.linkedEntryId !== sourceLedgerId,
              )
            : prev.l,
          clientFinancialBills: (prev.clientFinancialBills || []).filter(
            (item) => item.id !== bill.id && item.id !== bill.linkedBillId,
          ),
          bookkeepingEntries: (prev.bookkeepingEntries || []).filter(
            (entry) =>
              !linkedCashIds.has(entry.id) &&
              entry.billId !== bill.id &&
              (!bill.linkedBillId || entry.billId !== bill.linkedBillId),
          ),
        };
      },
      `Excluiu conta a ${bill.tipo} (${client.nome}: ${bill.descricao} — ${brl(bill.valor)})`,
    );
    onNotify('Registro excluído.', true);
  };

  if (mode === 'entradas_saidas') {
    const activeCategories: readonly string[] = CLIENT_CASH_CATEGORIES[cashTipo];
    const hasCustomCategory = cashCategoria && !activeCategories.includes(cashCategoria);
    const hasCustomAccount = cashConta && !usedAccounts.includes(cashConta);
    const hasCustomCostCenter =
      cashCentroCusto && !(CLIENT_COST_CENTERS as readonly string[]).includes(cashCentroCusto);

    return (
      <section
        data-testid="client-cashflow-workspace"
        className="rounded-2xl border border-[#D8E1EE] dark:border-[#1B3050] bg-white dark:bg-[#0D1B33] p-5 space-y-4 shadow-[0_10px_26px_-22px_rgba(6,17,36,0.45)]"
      >
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h4 className="font-display text-sm sm:text-base font-extrabold text-[#0A1D3B] dark:text-[#F1F5FB]">
              Fluxo de Caixa — {client.nome}
            </h4>
            <p className="text-xs text-[#4A5E7A] dark:text-[#9DB2CE]">
              Cadastro completo de entradas e saídas com contraparte, conta bancária, centro de custo, situação e comprovante.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              data-testid="client-fin-report-btn"
              onClick={() => setReportModalOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#CBD7E8] dark:border-[#243B60] bg-[#F7FAFE] dark:bg-[#091529] px-3 py-2 text-xs font-bold text-[#0A1D3B] dark:text-[#F1F5FB] hover:border-[#D4A437] transition cursor-pointer whitespace-nowrap"
            >
              <FileText className="h-3.5 w-3.5 text-[#0D7B7B] dark:text-[#5EEAD4]" aria-hidden="true" />
              Relatório PDF
            </button>
            {effectiveCanCreate && (
              <>
                <button
                  type="button"
                  data-testid="client-cashflow-btn-entrada"
                  onClick={() => handleOpenCashAction('entrada')}
                  className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-extrabold transition cursor-pointer whitespace-nowrap ${
                    showCashForm && !editingCashId && cashTipo === 'entrada'
                      ? 'bg-[#0E7A54] text-white ring-2 ring-[#0E7A54]/35 shadow-sm'
                      : 'bg-[#0E7A54] text-white hover:brightness-110'
                  }`}
                >
                  <ArrowUpCircle className="h-3.5 w-3.5" aria-hidden="true" />
                  Dar Entrada
                </button>
                <button
                  type="button"
                  data-testid="client-cashflow-btn-saida"
                  onClick={() => handleOpenCashAction('saida')}
                  className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-extrabold transition cursor-pointer whitespace-nowrap ${
                    showCashForm && !editingCashId && cashTipo === 'saida'
                      ? 'bg-[#B9382C] text-white ring-2 ring-[#B9382C]/35 shadow-sm'
                      : 'bg-[#B9382C] text-white hover:brightness-110'
                  }`}
                >
                  <ArrowDownCircle className="h-3.5 w-3.5" aria-hidden="true" />
                  Dar Saída
                </button>
              </>
            )}
          </div>
        </div>

        {/* Unified Previsto × Realizado Summary Strip (Zero Double-Counting) */}
        <div
          data-testid="client-cashflow-previsto-realizado-strip"
          className="rounded-xl border border-[#DCE5F2] dark:border-[#1B3050] bg-[#F7FAFE] dark:bg-[#091529] grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-[#DCE5F2] dark:divide-[#1B3050]"
        >
          <div className="p-3.5">
            <div className="flex items-center justify-between text-xs text-[#4A5E7A] dark:text-[#9DB2CE]">
              <span className="font-bold">Saldo Inicial</span>
              <Wallet className="h-4 w-4 text-[#4A5E7A] dark:text-[#9DB2CE]" aria-hidden="true" />
            </div>
            <div className="mt-1 font-mono-num text-lg font-extrabold text-[#0A1D3B] dark:text-[#F1F5FB]">
              {brl(unifiedCashSnapshot.saldoInicial)}
            </div>
            <div className="text-[11px] text-[#4A5E7A] dark:text-[#9DB2CE]">
              {cashMonth ? `Acumulado antes de ${cashMonth}` : 'Início do período'}
            </div>
          </div>

          <div className="p-3.5">
            <div className="flex items-center justify-between text-xs text-[#4A5E7A] dark:text-[#9DB2CE]">
              <span className="font-bold">Entradas Realizadas / Previstas</span>
              <ArrowUpCircle className="h-4 w-4 text-[#0E7A54] dark:text-[#34D399]" aria-hidden="true" />
            </div>
            <div className="mt-1 font-mono-num text-lg font-extrabold text-[#0E7A54] dark:text-[#34D399]">
              {brl(unifiedCashSnapshot.entradasRealizadas)}
            </div>
            <div className="text-[11px] text-[#4A5E7A] dark:text-[#9DB2CE] font-mono-num">
              Previstas: +{brl(unifiedCashSnapshot.entradasPrevistas)}
            </div>
          </div>

          <div className="p-3.5">
            <div className="flex items-center justify-between text-xs text-[#4A5E7A] dark:text-[#9DB2CE]">
              <span className="font-bold">Saídas Realizadas / Previstas</span>
              <ArrowDownCircle className="h-4 w-4 text-[#B9382C] dark:text-[#F07B6E]" aria-hidden="true" />
            </div>
            <div className="mt-1 font-mono-num text-lg font-extrabold text-[#B9382C] dark:text-[#F07B6E]">
              {brl(unifiedCashSnapshot.saidasRealizadas)}
            </div>
            <div className="text-[11px] text-[#4A5E7A] dark:text-[#9DB2CE] font-mono-num">
              Previstas: -{brl(unifiedCashSnapshot.saidasPrevistas)}
            </div>
          </div>

          <div className="p-3.5">
            <div className="flex items-center justify-between text-xs text-[#4A5E7A] dark:text-[#9DB2CE]">
              <span className="font-bold">Saldo Realizado / Previsto</span>
              <Clock className="h-4 w-4 text-[#B86E00] dark:text-[#E5BD59]" aria-hidden="true" />
            </div>
            <div
              className={`mt-1 font-mono-num text-lg font-extrabold ${
                unifiedCashSnapshot.saldoRealizado >= 0
                  ? 'text-[#0A1D3B] dark:text-[#F1F5FB]'
                  : 'text-[#B9382C] dark:text-[#F07B6E]'
              }`}
            >
              {brl(unifiedCashSnapshot.saldoRealizado)}
            </div>
            <div className="text-[11px] text-[#4A5E7A] dark:text-[#9DB2CE] font-mono-num">
              Saldo Previsto: <strong>{brl(unifiedCashSnapshot.saldoPrevisto)}</strong>
            </div>
          </div>
        </div>

        {/* Complete Cash Entry Registration / Edit Form */}
        {showCashForm && (effectiveCanCreate || (Boolean(editingCashId) && effectiveCanEdit)) && (
          <form
            data-testid="client-cashflow-form"
            onSubmit={handleSaveCashEntry}
            className="rounded-xl border border-[#CBD7E8] dark:border-[#243B60] bg-[#F7FAFE] dark:bg-[#091529] p-4 sm:p-5 space-y-4"
          >
            {/* Form Header + Type Toggle */}
            <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#DCE5F2] dark:border-[#1B3050]">
              <div>
                <div className="text-sm font-extrabold text-[#0A1D3B] dark:text-[#F1F5FB]">
                  {editingCashId
                    ? 'Editar Lançamento do Fluxo de Caixa'
                    : cashTipo === 'entrada'
                      ? 'Cadastro Completo de Entrada'
                      : 'Cadastro Completo de Saída'}
                </div>
                <div className="text-[11px] text-[#5A6D88] dark:text-[#8FA4C2]">
                  Preencha os dados financeiros, bancários e documentais da movimentação exclusiva de {client.nome}.
                </div>
              </div>
              <div
                role="group"
                aria-label="Selecionar tipo de movimentação"
                className="inline-flex rounded-lg bg-[#EEF3FA] dark:bg-[#132542] p-0.5 gap-0.5"
              >
                <button
                  type="button"
                  onClick={() => handleCashTipoChange('entrada')}
                  className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-md text-xs font-bold transition cursor-pointer ${
                    cashTipo === 'entrada'
                      ? 'bg-[#0E7A54] text-white'
                      : 'text-[#4A5E7A] dark:text-[#9DB2CE] hover:text-[#0A1D3B] dark:hover:text-white'
                  }`}
                >
                  <ArrowUpCircle className="h-3.5 w-3.5" aria-hidden="true" />
                  Entrada (+)
                </button>
                <button
                  type="button"
                  onClick={() => handleCashTipoChange('saida')}
                  className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-md text-xs font-bold transition cursor-pointer ${
                    cashTipo === 'saida'
                      ? 'bg-[#B9382C] text-white'
                      : 'text-[#4A5E7A] dark:text-[#9DB2CE] hover:text-[#0A1D3B] dark:hover:text-white'
                  }`}
                >
                  <ArrowDownCircle className="h-3.5 w-3.5" aria-hidden="true" />
                  Saída (-)
                </button>
              </div>
            </div>

            {/* Section 1: Dados Principais */}
            <div className="space-y-2.5">
              <div className="text-[11px] font-extrabold uppercase tracking-[0.07em] text-[#4A5E7A] dark:text-[#8FA4C2]">
                1. Dados Principais da Movimentação
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
                <label className="block sm:col-span-2 font-bold text-[#4A5E7A] dark:text-[#9DB2CE]">
                  Descrição detalhada *
                  <input
                    type="text"
                    required
                    data-testid="cashflow-input-descricao"
                    placeholder={
                      cashTipo === 'entrada'
                        ? 'Ex.: Recebimento NF-e 1042 — Consultoria mensal'
                        : 'Ex.: Pagamento fornecedor de insumos — Pedido 482'
                    }
                    value={cashDescricao}
                    onChange={(e) => setCashDescricao(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-[#CBD7E8] dark:border-[#1E3558] bg-white dark:bg-[#0D1B33] px-2.5 py-2 text-sm text-[#0A1D3B] dark:text-[#F1F5FB]"
                  />
                </label>

                <label className="block font-bold text-[#4A5E7A] dark:text-[#9DB2CE]">
                  Valor (R$) *
                  <input
                    type="number"
                    step="0.01"
                    min="0.01"
                    required
                    data-testid="cashflow-input-valor"
                    placeholder="0,00"
                    value={cashValor}
                    onChange={(e) => setCashValor(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-[#CBD7E8] dark:border-[#1E3558] bg-white dark:bg-[#0D1B33] px-2.5 py-2 text-sm font-mono-num text-[#0A1D3B] dark:text-[#F1F5FB]"
                  />
                </label>

                <label className="block font-bold text-[#4A5E7A] dark:text-[#9DB2CE]">
                  Situação *
                  <select
                    data-testid="cashflow-select-status"
                    value={cashStatus}
                    onChange={(e) => setCashStatus(e.target.value as BookkeepingStatus)}
                    className="mt-1 w-full rounded-lg border border-[#CBD7E8] dark:border-[#1E3558] bg-white dark:bg-[#0D1B33] px-2.5 py-2 text-sm font-medium text-[#0A1D3B] dark:text-[#F1F5FB]"
                  >
                    <option value="efetivado">Efetivado / Realizado</option>
                    <option value="previsto">Previsto / Agendado</option>
                  </select>
                </label>

                <label className="block font-bold text-[#4A5E7A] dark:text-[#9DB2CE]">
                  Data do lançamento *
                  <input
                    type="date"
                    required
                    data-testid="cashflow-input-data"
                    value={cashData}
                    onChange={(e) => {
                      setCashData(e.target.value);
                      if (e.target.value.length >= 7) {
                        setCashCompetencia(e.target.value.slice(0, 7));
                      }
                    }}
                    className="mt-1 w-full rounded-lg border border-[#CBD7E8] dark:border-[#1E3558] bg-white dark:bg-[#0D1B33] px-2.5 py-2 text-sm font-mono-num text-[#0A1D3B] dark:text-[#F1F5FB]"
                  />
                </label>

                <label className="block font-bold text-[#4A5E7A] dark:text-[#9DB2CE]">
                  Competência (Mês/Ano)
                  <input
                    type="month"
                    data-testid="cashflow-input-competencia"
                    value={cashCompetencia}
                    onChange={(e) => setCashCompetencia(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-[#CBD7E8] dark:border-[#1E3558] bg-white dark:bg-[#0D1B33] px-2.5 py-2 text-sm font-mono-num text-[#0A1D3B] dark:text-[#F1F5FB]"
                  />
                </label>

                <label className="block font-bold text-[#4A5E7A] dark:text-[#9DB2CE]">
                  Categoria *
                  <select
                    data-testid="cashflow-select-categoria"
                    value={cashCategoria}
                    onChange={(e) => setCashCategoria(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-[#CBD7E8] dark:border-[#1E3558] bg-white dark:bg-[#0D1B33] px-2.5 py-2 text-sm font-medium text-[#0A1D3B] dark:text-[#F1F5FB]"
                  >
                    {hasCustomCategory && <option value={cashCategoria}>{cashCategoria}</option>}
                    {activeCategories.map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="block font-bold text-[#4A5E7A] dark:text-[#9DB2CE]">
                  Centro de Custo / Depto.
                  <select
                    data-testid="cashflow-select-centro-custo"
                    value={cashCentroCusto}
                    onChange={(e) => setCashCentroCusto(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-[#CBD7E8] dark:border-[#1E3558] bg-white dark:bg-[#0D1B33] px-2.5 py-2 text-sm font-medium text-[#0A1D3B] dark:text-[#F1F5FB]"
                  >
                    {hasCustomCostCenter && (
                      <option value={cashCentroCusto}>{cashCentroCusto}</option>
                    )}
                    {CLIENT_COST_CENTERS.map((cc) => (
                      <option key={cc} value={cc}>
                        {cc}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
            </div>

            {/* Section 2: Contraparte, Banco & Pagamento */}
            <div className="space-y-2.5 pt-2 border-t border-[#E3EAF4] dark:border-[#1B3050]">
              <div className="text-[11px] font-extrabold uppercase tracking-[0.07em] text-[#4A5E7A] dark:text-[#8FA4C2]">
                2. Contraparte, Conta Bancária e Pagamento
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
                <label className="block font-bold text-[#4A5E7A] dark:text-[#9DB2CE]">
                  {cashTipo === 'entrada' ? 'Cliente / Pagador' : 'Fornecedor / Favorecido'}
                  <input
                    type="text"
                    list="portal-cash-parties"
                    data-testid="cashflow-input-contraparte"
                    placeholder={
                      cashTipo === 'entrada'
                        ? 'Ex.: Comércio Alpha Ltda'
                        : 'Ex.: Distribuidora Central S/A'
                    }
                    value={cashContraparte}
                    onChange={(e) => {
                      const val = e.target.value;
                      setCashContraparte(val);
                      if (cashTipo === 'entrada') {
                        const matched = companyCustomers.find((c) => c.nome === val);
                        if (matched?.documento) setCashContraparteDoc(matched.documento);
                      } else {
                        const matched = companySuppliers.find((s) => s.razaoSocial === val);
                        if (matched?.documento) setCashContraparteDoc(matched.documento);
                      }
                    }}
                    className="mt-1 w-full rounded-lg border border-[#CBD7E8] dark:border-[#1E3558] bg-white dark:bg-[#0D1B33] px-2.5 py-2 text-sm text-[#0A1D3B] dark:text-[#F1F5FB]"
                  />
                  <datalist id="portal-cash-parties">
                    {cashTipo === 'entrada'
                      ? companyCustomers.map((c) => (
                          <option key={c.id} value={c.nome}>
                            {c.codigo}
                            {c.documento ? ` · ${c.documento}` : ''}
                          </option>
                        ))
                      : companySuppliers.map((s) => (
                          <option key={s.id} value={s.razaoSocial}>
                            {s.codigo}
                            {s.documento ? ` · ${s.documento}` : ''}
                          </option>
                        ))}
                  </datalist>
                </label>

                <label className="block font-bold text-[#4A5E7A] dark:text-[#9DB2CE]">
                  CPF / CNPJ (opcional)
                  <input
                    type="text"
                    data-testid="cashflow-input-contraparte-doc"
                    placeholder="00.000.000/0001-00"
                    value={cashContraparteDoc}
                    onChange={(e) => setCashContraparteDoc(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-[#CBD7E8] dark:border-[#1E3558] bg-white dark:bg-[#0D1B33] px-2.5 py-2 text-sm font-mono-num text-[#0A1D3B] dark:text-[#F1F5FB]"
                  />
                </label>

                <label className="block font-bold text-[#4A5E7A] dark:text-[#9DB2CE]">
                  Conta Bancária / Caixa
                  <select
                    data-testid="cashflow-select-conta"
                    value={cashConta}
                    onChange={(e) => setCashConta(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-[#CBD7E8] dark:border-[#1E3558] bg-white dark:bg-[#0D1B33] px-2.5 py-2 text-sm text-[#0A1D3B] dark:text-[#F1F5FB]"
                  >
                    {hasCustomAccount && <option value={cashConta}>{cashConta}</option>}
                    {usedAccounts.map((acc) => (
                      <option key={acc} value={acc}>
                        {acc}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="block font-bold text-[#4A5E7A] dark:text-[#9DB2CE]">
                  Forma de Pagamento
                  <select
                    data-testid="cashflow-select-forma"
                    value={cashForma}
                    onChange={(e) => setCashForma(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-[#CBD7E8] dark:border-[#1E3558] bg-white dark:bg-[#0D1B33] px-2.5 py-2 text-sm text-[#0A1D3B] dark:text-[#F1F5FB]"
                  >
                    {PAYMENT_METHODS.map((m) => (
                      <option key={m} value={m}>
                        {m}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
            </div>

            {/* Section 3: Documento, Recorrência, Comprovante & Observações */}
            <div className="space-y-2.5 pt-2 border-t border-[#E3EAF4] dark:border-[#1B3050]">
              <div className="text-[11px] font-extrabold uppercase tracking-[0.07em] text-[#4A5E7A] dark:text-[#8FA4C2]">
                3. Documento, Recorrência e Comprovante
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
                <label className="block font-bold text-[#4A5E7A] dark:text-[#9DB2CE]">
                  Nº Documento / NF / Recibo
                  <input
                    type="text"
                    data-testid="cashflow-input-docref"
                    placeholder="Ex.: NF-e 120 / Recibo 44"
                    value={cashDocRef}
                    onChange={(e) => setCashDocRef(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-[#CBD7E8] dark:border-[#1E3558] bg-white dark:bg-[#0D1B33] px-2.5 py-2 text-sm font-mono-num text-[#0A1D3B] dark:text-[#F1F5FB]"
                  />
                </label>

                <label className="block font-bold text-[#4A5E7A] dark:text-[#9DB2CE]">
                  Recorrência
                  <select
                    data-testid="cashflow-select-recorrencia"
                    value={cashRecorrencia}
                    onChange={(e) =>
                      setCashRecorrencia(e.target.value as BookkeepingRecurrence)
                    }
                    className="mt-1 w-full rounded-lg border border-[#CBD7E8] dark:border-[#1E3558] bg-white dark:bg-[#0D1B33] px-2.5 py-2 text-sm text-[#0A1D3B] dark:text-[#F1F5FB]"
                  >
                    {CLIENT_RECURRENCE_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="block font-bold text-[#4A5E7A] dark:text-[#9DB2CE]">
                  Tags / Projeto (opcional)
                  <input
                    type="text"
                    data-testid="cashflow-input-tags"
                    placeholder="Ex.: Contrato Anual, Filial 01"
                    value={cashTags}
                    onChange={(e) => setCashTags(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-[#CBD7E8] dark:border-[#1E3558] bg-white dark:bg-[#0D1B33] px-2.5 py-2 text-sm text-[#0A1D3B] dark:text-[#F1F5FB]"
                  />
                </label>

                <div className="block font-bold text-[#4A5E7A] dark:text-[#9DB2CE]">
                  <span>Comprovante / NF (opcional)</span>
                  <div className="mt-1 flex items-center gap-2">
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept=".pdf,image/*,.xml,.doc,.docx,.xls,.xlsx"
                      onChange={handleAttachFileChange}
                      className="w-full text-xs file:mr-2 file:rounded-md file:border-0 file:bg-[#EEF3FA] dark:file:bg-[#132542] file:px-2.5 file:py-1.5 file:text-xs file:font-bold file:text-[#0A1D3B] dark:file:text-[#F1F5FB] text-[#4A5E7A] dark:text-[#9DB2CE]"
                    />
                  </div>
                  {(cashAnexoFile || cashAnexoExistente?.nome) && (
                    <div className="mt-1 flex items-center justify-between gap-2 text-[11px] font-medium text-[#0E7A54] dark:text-[#34D399]">
                      <span className="truncate">
                        {cashAnexoFile ? cashAnexoFile.name : cashAnexoExistente?.nome}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setCashAnexoFile(null);
                          setCashAnexoExistente(null);
                          if (fileInputRef.current) fileInputRef.current.value = '';
                        }}
                        className="text-[#B9382C] hover:underline shrink-0 cursor-pointer"
                        title="Remover anexo"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  )}
                </div>

                <label className="block sm:col-span-2 lg:col-span-4 font-bold text-[#4A5E7A] dark:text-[#9DB2CE]">
                  Observações internas / Detalhes adicionais (opcional)
                  <textarea
                    rows={2}
                    data-testid="cashflow-input-observacoes"
                    placeholder="Ex.: Rateio entre filiais, parcela 2/6, referência bancária ou instrução para a contabilidade..."
                    value={cashObservacoes}
                    onChange={(e) => setCashObservacoes(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-[#CBD7E8] dark:border-[#1E3558] bg-white dark:bg-[#0D1B33] px-2.5 py-2 text-sm text-[#0A1D3B] dark:text-[#F1F5FB]"
                  />
                </label>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => {
                  resetCashForm(cashTipo);
                  setShowCashForm(false);
                }}
                className="rounded-lg border border-[#CBD7E8] dark:border-[#1E3558] px-3.5 py-2 text-xs font-bold text-[#4A5E7A] dark:text-[#9DB2CE] cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={savingCash}
                data-testid="cashflow-submit-btn"
                className={`rounded-lg px-4 py-2 text-xs font-extrabold text-white transition hover:brightness-110 cursor-pointer disabled:opacity-60 ${
                  cashTipo === 'entrada' ? 'bg-[#0E7A54]' : 'bg-[#B9382C]'
                }`}
              >
                {savingCash
                  ? 'Salvando...'
                  : editingCashId
                    ? 'Salvar Alterações'
                    : cashTipo === 'entrada'
                      ? 'Confirmar Entrada'
                      : 'Confirmar Saída'}
              </button>
            </div>
          </form>
        )}

        {/* Filters */}
        <div className="flex flex-wrap items-center justify-between gap-2.5 pt-1">
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex items-center gap-1 rounded-lg bg-[#EEF3FA] dark:bg-[#132542] p-1">
              {(
                [
                  ['todos', 'Todos'],
                  ['entrada', 'Entradas'],
                  ['saida', 'Saídas'],
                ] as const
              ).map(([val, label]) => (
                <button
                  key={val}
                  type="button"
                  onClick={() => setCashTypeFilter(val)}
                  className={`px-2.5 py-1 rounded-md text-xs font-bold transition cursor-pointer ${
                    cashTypeFilter === val
                      ? 'bg-white dark:bg-[#0D1B33] text-[#0A1D3B] dark:text-[#F1F5FB] shadow-xs'
                      : 'text-[#4A5E7A] dark:text-[#9DB2CE]'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <select
              aria-label="Filtrar por situação"
              value={cashStatusFilter}
              onChange={(e) =>
                setCashStatusFilter(e.target.value as 'todos' | BookkeepingStatus)
              }
              className="rounded-lg border border-[#DCE5F2] dark:border-[#1B3050] bg-white dark:bg-[#091529] px-2.5 py-1.5 text-xs font-semibold text-[#0A1D3B] dark:text-[#F1F5FB]"
            >
              <option value="todos">Todas situações</option>
              <option value="efetivado">Efetivados</option>
              <option value="previsto">Previstos</option>
            </select>

            <select
              aria-label="Filtrar por conta bancária"
              value={cashAccountFilter}
              onChange={(e) => setCashAccountFilter(e.target.value)}
              className="rounded-lg border border-[#DCE5F2] dark:border-[#1B3050] bg-white dark:bg-[#091529] px-2.5 py-1.5 text-xs font-semibold text-[#0A1D3B] dark:text-[#F1F5FB]"
            >
              <option value="todas">Todas contas</option>
              {usedAccounts.map((acc) => (
                <option key={acc} value={acc}>
                  {acc}
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <div className="relative">
              <Search
                className="h-3.5 w-3.5 text-[#5A6D88] dark:text-[#8FA4C2] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                type="search"
                placeholder="Buscar descrição, contraparte, NF..."
                value={cashSearch}
                onChange={(e) => setCashSearch(e.target.value)}
                className="w-52 sm:w-60 rounded-lg border border-[#DCE5F2] dark:border-[#1B3050] bg-white dark:bg-[#091529] pl-8 pr-2.5 py-1.5 text-xs text-[#0A1D3B] dark:text-[#F1F5FB]"
              />
            </div>

            <label className="font-bold text-[#4A5E7A] dark:text-[#9DB2CE] flex items-center gap-1.5">
              <span>Mês:</span>
              <input
                type="month"
                value={cashMonth}
                onChange={(e) => setCashMonth(e.target.value)}
                className="rounded-lg border border-[#DCE5F2] dark:border-[#1B3050] bg-white dark:bg-[#091529] px-2.5 py-1 text-xs font-mono-num text-[#0A1D3B] dark:text-[#F1F5FB]"
              />
            </label>
            {cashMonth && (
              <button
                type="button"
                onClick={() => setCashMonth('')}
                className="text-xs font-bold text-[#14366B] dark:text-[#8BB7F6] hover:underline cursor-pointer"
              >
                Ver tudo
              </button>
            )}
          </div>
        </div>

        {/* Enriched Ledger Table */}
        <div className="overflow-x-auto border-t border-[#E3EAF4] dark:border-[#1B3050] pt-2">
          {visibleCashEntries.length > 0 ? (
            <table className="w-full text-sm border-collapse min-w-[780px]">
              <thead>
                <tr className="bg-[#EEF3FA] dark:bg-[#132542] text-left text-xs font-bold uppercase tracking-wider text-[#4A5E7A] dark:text-[#9DB2CE]">
                  <th className="px-3.5 py-2.5">Data</th>
                  <th className="px-3.5 py-2.5">Descrição & Contraparte</th>
                  <th className="px-3.5 py-2.5">Classificação</th>
                  <th className="px-3.5 py-2.5">Conta & Pagamento</th>
                  <th className="px-3.5 py-2.5">Situação</th>
                  <th className="px-3.5 py-2.5 text-right">Valor</th>
                  <th className="px-3.5 py-2.5 text-right">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E3EAF4] dark:divide-[#1B3050]">
                {visibleCashEntries.map((entry) => {
                  const isPrevisto = entry.status === 'previsto';
                  const recLabel =
                    entry.recorrencia && entry.recorrencia !== 'unico'
                      ? RECURRENCE_LABELS[entry.recorrencia]
                      : null;
                  return (
                    <tr
                      key={entry.id}
                      data-testid={`portal-cash-row-${entry.id}`}
                      className="hover:bg-[#F4F7FC] dark:hover:bg-[#132542]/60"
                    >
                      <td className="px-3.5 py-2.5 font-mono-num text-xs whitespace-nowrap">
                        <div className="font-semibold text-[#0A1D3B] dark:text-[#F1F5FB]">
                          {formatDate(entry.data)}
                        </div>
                        {entry.competencia && entry.competencia !== entry.data.slice(0, 7) && (
                          <div className="text-[10.5px] text-[#5A6D88] dark:text-[#8FA4C2]">
                            Comp. {entry.competencia}
                          </div>
                        )}
                      </td>

                      <td className="px-3.5 py-2.5 max-w-[280px]">
                        <div className="font-semibold text-[#0A1D3B] dark:text-[#F1F5FB]">
                          {entry.descricao}
                        </div>
                        {(entry.contraparte || entry.contraparteDoc) && (
                          <div className="text-[11px] text-[#4A5E7A] dark:text-[#9DB2CE] truncate">
                            {[entry.contraparte, entry.contraparteDoc].filter(Boolean).join(' · ')}
                          </div>
                        )}
                        {(entry.tags || entry.observacoes) && (
                          <div className="text-[10.5px] text-[#5A6D88] dark:text-[#8FA4C2] truncate">
                            {[entry.tags, entry.observacoes].filter(Boolean).join(' · ')}
                          </div>
                        )}
                      </td>

                      <td className="px-3.5 py-2.5 text-xs">
                        <div className="font-semibold text-[#0A1D3B] dark:text-[#F1F5FB]">
                          {entry.categoria}
                        </div>
                        {entry.centroCusto && (
                          <div className="text-[11px] text-[#4A5E7A] dark:text-[#9DB2CE]">
                            {entry.centroCusto}
                          </div>
                        )}
                      </td>

                      <td className="px-3.5 py-2.5 text-xs">
                        <div className="font-semibold text-[#0A1D3B] dark:text-[#F1F5FB]">
                          {entry.conta || 'Conta não informada'}
                        </div>
                        <div className="text-[11px] text-[#4A5E7A] dark:text-[#9DB2CE]">
                          {[entry.forma, entry.documentoRef].filter(Boolean).join(' · ') || '—'}
                        </div>
                        {entry.anexoNome && (
                          <div className="mt-0.5 flex items-center gap-2 text-[11px]">
                            <span className="inline-flex items-center gap-1 text-[#8A6512] dark:text-[#E5BD59] font-semibold truncate max-w-[140px]">
                              <Paperclip className="h-3 w-3 shrink-0" aria-hidden="true" />
                              <span className="truncate">{entry.anexoNome}</span>
                            </span>
                            <button
                              type="button"
                              onClick={() => handlePreviewCashAttachment(entry)}
                              className="inline-flex items-center gap-0.5 font-bold text-[#14366B] dark:text-[#8BB7F6] hover:underline cursor-pointer"
                              title="Visualizar comprovante"
                            >
                              <Eye className="h-3 w-3" />
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleDownloadCashAttachment(entry)}
                              className="inline-flex items-center gap-0.5 font-bold text-[#14366B] dark:text-[#8BB7F6] hover:underline cursor-pointer"
                              title="Baixar comprovante"
                            >
                              <Download className="h-3 w-3" />
                            </button>
                          </div>
                        )}
                      </td>

                      <td className="px-3.5 py-2.5 text-xs whitespace-nowrap">
                        <div className="flex flex-col gap-0.5">
                          <StatusLabel
                            tone={entry.tipo === 'entrada' ? 'success' : 'danger'}
                            label={entry.tipo === 'entrada' ? 'Entrada' : 'Saída'}
                          />
                          <span
                            className={`text-[11px] font-semibold ${
                              isPrevisto
                                ? 'text-[#B86E00] dark:text-[#FCD34D]'
                                : 'text-[#4A5E7A] dark:text-[#9DB2CE]'
                            }`}
                          >
                            {isPrevisto ? 'Previsto' : 'Efetivado'}
                            {recLabel ? ` · ${recLabel}` : ''}
                          </span>
                          {!isPrevisto && entry.baixadoPor && (
                            <span
                              data-testid="portal-cash-settled-by"
                              className="text-[10.5px] text-[#4A5E7A] dark:text-[#9DB2CE]"
                            >
                              Baixado por:{' '}
                              <strong className="text-[#0A1D3B] dark:text-[#F1F5FB]">
                                {entry.baixadoPor}
                              </strong>
                            </span>
                          )}
                        </div>
                      </td>

                      <td
                        className={`px-3.5 py-2.5 text-right font-mono-num font-bold whitespace-nowrap ${
                          entry.tipo === 'entrada'
                            ? 'text-[#0E7A54] dark:text-[#34D399]'
                            : 'text-[#B9382C] dark:text-[#F07B6E]'
                        }`}
                      >
                        {entry.tipo === 'entrada' ? '+' : '-'} {brl(entry.valor)}
                      </td>

                      <td className="px-3.5 py-2.5 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-2.5">
                          {effectiveCanEdit && isPrevisto && (
                            <button
                              type="button"
                              data-testid="portal-cash-settle-btn"
                              onClick={() => handleToggleCashStatus(entry)}
                              title="Baixar lançamento previsto e gerar recibo"
                              className="inline-flex items-center gap-1 text-xs font-bold text-[#0E7A54] dark:text-[#34D399] hover:underline cursor-pointer"
                            >
                              <CheckCircle2 className="h-3.5 w-3.5" />
                              Baixar
                            </button>
                          )}
                          {!isPrevisto && (
                            <button
                              type="button"
                              data-testid="portal-cash-receipt-btn"
                              onClick={() => handleOpenCashEntryReceipt(entry, false)}
                              title="Visualizar recibo da movimentação efetivada"
                              className="inline-flex items-center gap-1 text-xs font-bold text-[#0B5B53] dark:text-[#5EEAD4] hover:underline cursor-pointer"
                            >
                              <ReceiptText className="h-3.5 w-3.5" />
                              Visualizar Recibo
                            </button>
                          )}
                          {effectiveCanEdit && (
                            <button
                              type="button"
                              onClick={() => handleEditCashEntry(entry)}
                              aria-label={`Editar lançamento ${entry.descricao}`}
                              title="Editar lançamento"
                              className="inline-flex items-center text-xs font-bold text-[#14366B] dark:text-[#8BB7F6] hover:underline cursor-pointer"
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </button>
                          )}
                          {effectiveCanDelete && (
                            <button
                              type="button"
                              onClick={() => handleDeleteCashEntry(entry)}
                              aria-label={`Excluir lançamento ${entry.descricao}`}
                              title="Excluir lançamento"
                              className="inline-flex items-center text-xs font-bold text-[#B4232C] dark:text-[#F88B94] hover:underline cursor-pointer"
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
            <div className="py-8 text-center text-xs text-[#4A5E7A] dark:text-[#9DB2CE]">
              Nenhuma movimentação encontrada no Fluxo de Caixa desta empresa para os filtros selecionados.
            </div>
          )}
        </div>
        <SettlementReceiptModal
          open={Boolean(portalReceiptModal)}
          state={state}
          context={portalReceiptModal?.context || null}
          justSettled={portalReceiptModal?.justSettled}
          initialSelection={portalReceiptModal?.initialSelection}
          onClose={() => setPortalReceiptModal(null)}
          onUpdateState={onUpdateState}
          onPreviewFile={onPreviewFile}
          onNotify={onNotify}
        />
        <UnifiedReportModal
          open={reportModalOpen}
          state={state}
          reportKey={unifiedReportKey}
          context={unifiedReportContext}
          targetClientId={client.id}
          allowCompanySwitch={false}
          actorName={effectiveActorName}
          onClose={() => setReportModalOpen(false)}
          onUpdateState={readOnly ? undefined : onUpdateState}
          onPreviewFile={onPreviewFile}
          onNotify={onNotify}
        />
      </section>
    );
  }

  // Contas a Pagar or Contas a Receber (strictly isolated per company)
  const isPayable = billTipo === 'pagar';
  const titleLabel = isPayable ? 'Contas a Pagar' : 'Contas a Receber';
  const partyLabel = isPayable ? 'Fornecedor' : 'Cliente / Pagador';
  const settledActionLabel = isPayable ? 'Baixar' : 'Receber';
  const settledStatusLabel = isPayable ? 'Pago' : 'Recebido';

  return (
    <section className="rounded-2xl border border-[#D8E1EE] dark:border-[#1B3050] bg-white dark:bg-[#0D1B33] p-5 space-y-4 shadow-[0_10px_26px_-22px_rgba(6,17,36,0.45)]">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h4 className="font-display text-sm font-extrabold text-[#0A1D3B] dark:text-[#F1F5FB]">
            {titleLabel} — {client.nome}
          </h4>
          <p className="text-xs text-[#4A5E7A] dark:text-[#9DB2CE]">
            {isPayable
              ? 'Controle de obrigações da empresa, incluindo mensalidades e cobranças em aberto com a APEX, com baixa sincronizada e emissão de recibo.'
              : 'Controle financeiro próprio e exclusivo desta empresa, isolado dos dados de outras empresas.'}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            data-testid="client-fin-report-btn"
            onClick={() => setReportModalOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#CBD7E8] dark:border-[#243B60] bg-[#F7FAFE] dark:bg-[#091529] px-3 py-2 text-xs font-bold text-[#0A1D3B] dark:text-[#F1F5FB] hover:border-[#D4A437] transition cursor-pointer whitespace-nowrap"
          >
            <FileText className="h-3.5 w-3.5 text-[#0D7B7B] dark:text-[#5EEAD4]" aria-hidden="true" />
            Relatório PDF
          </button>
          {effectiveCanCreate && (
            <button
              type="button"
              onClick={() => {
                if (showBillForm) {
                  resetBillForm();
                  setShowBillForm(false);
                } else {
                  resetBillForm();
                  setShowBillForm(true);
                }
              }}
              className="inline-flex items-center gap-1.5 rounded-xl apex-btn-primary px-3.5 py-2 text-xs font-extrabold cursor-pointer whitespace-nowrap"
            >
              <Plus className="h-3.5 w-3.5" />
              {showBillForm
                ? 'Fechar formulário'
                : isPayable
                  ? 'Nova conta a pagar'
                  : 'Nova conta a receber'}
            </button>
          )}
        </div>
      </div>

      {/* KPI Summary */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="rounded-xl border border-[#DCE5F2] dark:border-[#1B3050] bg-[#F7FAFE] dark:bg-[#091529] p-3.5">
          <div className="text-xs font-bold text-[#4A5E7A] dark:text-[#9DB2CE]">
            {isPayable ? 'Em aberto a pagar' : 'Em aberto a receber'}
          </div>
          <div className="mt-1 font-mono-num text-lg font-extrabold text-[#0A1D3B] dark:text-[#F1F5FB]">
            {brl(billSummary.totalAberto)}
          </div>
          <div className="text-[11px] text-[#4A5E7A] dark:text-[#9DB2CE] font-mono-num">
            {billSummary.qtdAberto} título(s) em aberto
          </div>
        </div>

        <div className="rounded-xl border border-[#DCE5F2] dark:border-[#1B3050] bg-[#F7FAFE] dark:bg-[#091529] p-3.5">
          <div className="text-xs font-bold text-[#4A5E7A] dark:text-[#9DB2CE]">Vencidas</div>
          <div
            className={`mt-1 font-mono-num text-lg font-extrabold ${
              billSummary.qtdVencido > 0
                ? 'text-[#B9382C] dark:text-[#F07B6E]'
                : 'text-[#0E7A54] dark:text-[#34D399]'
            }`}
          >
            {brl(billSummary.totalVencido)}
          </div>
          <div className="text-[11px] text-[#4A5E7A] dark:text-[#9DB2CE] font-mono-num">
            {billSummary.qtdVencido} título(s) vencido(s)
          </div>
        </div>

        <div className="rounded-xl border border-[#DCE5F2] dark:border-[#1B3050] bg-[#F7FAFE] dark:bg-[#091529] p-3.5">
          <div className="text-xs font-bold text-[#4A5E7A] dark:text-[#9DB2CE]">
            {isPayable ? 'Total pago' : 'Total recebido'}
          </div>
          <div className="mt-1 font-mono-num text-lg font-extrabold text-[#0E7A54] dark:text-[#34D399]">
            {brl(billSummary.totalQuitado)}
          </div>
          <div className="text-[11px] text-[#4A5E7A] dark:text-[#9DB2CE] font-mono-num">
            {billSummary.qtdQuitado} título(s) quitado(s)
          </div>
        </div>
      </div>

      {/* Add / Edit Bill Form */}
      {showBillForm && (effectiveCanCreate || (Boolean(editingBillId) && effectiveCanEdit)) && (
        <form
          data-testid="portal-bill-form"
          onSubmit={handleSaveBill}
          className="rounded-xl border border-[#DCE5F2] dark:border-[#1B3050] bg-[#F7FAFE] dark:bg-[#091529] p-4 space-y-3"
        >
          {editingBillId && (
            <div className="text-xs font-extrabold text-[#0A1D3B] dark:text-[#F1F5FB] pb-2 border-b border-[#DCE5F2] dark:border-[#1B3050]">
              Editando {isPayable ? 'conta a pagar' : 'conta a receber'}
            </div>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
            <label className="block sm:col-span-2 font-bold text-[#4A5E7A] dark:text-[#9DB2CE]">
              Descrição
              <input
                type="text"
                required
                data-testid="portal-bill-input-desc"
                placeholder={
                  isPayable
                    ? 'Ex.: Aluguel comercial ou Fornecedor de insumos'
                    : 'Ex.: Venda parcelada ou Prestação de serviço'
                }
                value={billDesc}
                onChange={(e) => setBillDesc(e.target.value)}
                className="mt-1 w-full rounded-lg border border-[#CBD7E8] dark:border-[#1E3558] bg-white dark:bg-[#0D1B33] px-2.5 py-2 text-sm text-[#0A1D3B] dark:text-[#F1F5FB]"
              />
            </label>

            <label className="block font-bold text-[#4A5E7A] dark:text-[#9DB2CE]">
              {partyLabel}
              <input
                type="text"
                list="portal-bill-parties"
                data-testid="portal-bill-input-party"
                placeholder={`Nome do ${partyLabel.toLowerCase()}`}
                value={billParty}
                onChange={(e) => {
                  const val = e.target.value;
                  setBillParty(val);
                  const foundCust = !isPayable
                    ? companyCustomers.find(
                        (c) => c.nome.trim().toLowerCase() === val.trim().toLowerCase(),
                      )
                    : undefined;
                  const foundSupp = isPayable
                    ? companySuppliers.find(
                        (s) => s.razaoSocial.trim().toLowerCase() === val.trim().toLowerCase(),
                      )
                    : undefined;
                  if (foundCust?.documento) setBillPartyDoc(foundCust.documento);
                  else if (foundSupp?.documento) setBillPartyDoc(foundSupp.documento);
                }}
                className="mt-1 w-full rounded-lg border border-[#CBD7E8] dark:border-[#1E3558] bg-white dark:bg-[#0D1B33] px-2.5 py-2 text-sm text-[#0A1D3B] dark:text-[#F1F5FB]"
              />
              <datalist id="portal-bill-parties">
                {!isPayable
                  ? companyCustomers.map((c) => (
                      <option key={c.id} value={c.nome}>
                        {c.codigo}
                        {c.documento ? ` · ${c.documento}` : ''}
                      </option>
                    ))
                  : companySuppliers.map((s) => (
                      <option key={s.id} value={s.razaoSocial}>
                        {s.codigo}
                        {s.documento ? ` · ${s.documento}` : ''}
                      </option>
                    ))}
              </datalist>
            </label>

            <label className="block font-bold text-[#4A5E7A] dark:text-[#9DB2CE]">
              CNPJ / CPF contraparte (opcional)
              <input
                type="text"
                data-testid="portal-bill-input-doc"
                placeholder="00.000.000/0000-00"
                value={billPartyDoc}
                onChange={(e) => setBillPartyDoc(e.target.value)}
                className="mt-1 w-full rounded-lg border border-[#CBD7E8] dark:border-[#1E3558] bg-white dark:bg-[#0D1B33] px-2.5 py-2 text-sm font-mono-num text-[#0A1D3B] dark:text-[#F1F5FB]"
              />
            </label>

            {!isCompanyRestricted && otherRegisteredCompanies.length > 0 && (
              <label className="block sm:col-span-2 font-bold text-[#4A5E7A] dark:text-[#9DB2CE]">
                Empresa cadastrada no APEX (integração automática AP ↔ AR)
                <select
                  data-testid="portal-bill-select-intercompany"
                  value={billIntercompanyId}
                  onChange={(e) => {
                    const nextId = e.target.value;
                    setBillIntercompanyId(nextId);
                    const target = otherRegisteredCompanies.find((c) => c.id === nextId);
                    if (target) {
                      setBillParty(target.nome);
                      setBillPartyDoc(target.doc || '');
                    }
                  }}
                  className="mt-1 w-full rounded-lg border border-[#CBD7E8] dark:border-[#1E3558] bg-white dark:bg-[#0D1B33] px-2.5 py-2 text-sm text-[#0A1D3B] dark:text-[#F1F5FB]"
                >
                  <option value="">Contraparte externa (sem espelho automático)</option>
                  {otherRegisteredCompanies.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.nome}
                      {c.doc ? ` · ${c.doc}` : ''}
                    </option>
                  ))}
                </select>
              </label>
            )}

            <label className="block font-bold text-[#4A5E7A] dark:text-[#9DB2CE]">
              Categoria
              <select
                value={billCategory}
                onChange={(e) => setBillCategory(e.target.value)}
                className="mt-1 w-full rounded-lg border border-[#CBD7E8] dark:border-[#1E3558] bg-white dark:bg-[#0D1B33] px-2.5 py-2 text-sm text-[#0A1D3B] dark:text-[#F1F5FB]"
              >
                {CLIENT_BILL_CATEGORIES[billTipo].map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </label>

            <label className="block font-bold text-[#4A5E7A] dark:text-[#9DB2CE]">
              Vencimento
              <input
                type="date"
                required
                data-testid="portal-bill-input-due"
                value={billDue}
                onChange={(e) => setBillDue(e.target.value)}
                className="mt-1 w-full rounded-lg border border-[#CBD7E8] dark:border-[#1E3558] bg-white dark:bg-[#0D1B33] px-2.5 py-2 text-sm font-mono-num text-[#0A1D3B] dark:text-[#F1F5FB]"
              />
            </label>

            <label className="block font-bold text-[#4A5E7A] dark:text-[#9DB2CE]">
              Valor (R$)
              <input
                type="number"
                step="0.01"
                min="0.01"
                required
                data-testid="portal-bill-input-value"
                placeholder="0,00"
                value={billValue}
                onChange={(e) => setBillValue(e.target.value)}
                className="mt-1 w-full rounded-lg border border-[#CBD7E8] dark:border-[#1E3558] bg-white dark:bg-[#0D1B33] px-2.5 py-2 text-sm font-mono-num text-[#0A1D3B] dark:text-[#F1F5FB]"
              />
            </label>

            <label className="block font-bold text-[#4A5E7A] dark:text-[#9DB2CE]">
              Forma prevista
              <select
                value={billMethod}
                onChange={(e) => setBillMethod(e.target.value)}
                className="mt-1 w-full rounded-lg border border-[#CBD7E8] dark:border-[#1E3558] bg-white dark:bg-[#0D1B33] px-2.5 py-2 text-sm text-[#0A1D3B] dark:text-[#F1F5FB]"
              >
                {PAYMENT_METHODS.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
            </label>

            <label className="block font-bold text-[#4A5E7A] dark:text-[#9DB2CE]">
              Doc. / Boleto (opcional)
              <input
                type="text"
                placeholder="Ex.: NF 340 / Boleto"
                value={billDocRef}
                onChange={(e) => setBillDocRef(e.target.value)}
                className="mt-1 w-full rounded-lg border border-[#CBD7E8] dark:border-[#1E3558] bg-white dark:bg-[#0D1B33] px-2.5 py-2 text-sm text-[#0A1D3B] dark:text-[#F1F5FB]"
              />
            </label>

            <label className="block sm:col-span-2 lg:col-span-4 font-bold text-[#4A5E7A] dark:text-[#9DB2CE]">
              Observações (opcional)
              <input
                type="text"
                placeholder="Detalhes adicionais para o demonstrativo / recibo"
                value={billObs}
                onChange={(e) => setBillObs(e.target.value)}
                className="mt-1 w-full rounded-lg border border-[#CBD7E8] dark:border-[#1E3558] bg-white dark:bg-[#0D1B33] px-2.5 py-2 text-sm text-[#0A1D3B] dark:text-[#F1F5FB]"
              />
            </label>
          </div>

          {!editingBillId && matchedCounterpartCompany && (
            <div
              data-testid="portal-bill-intercompany-banner"
              className="rounded-lg border border-[#C89B3C]/45 bg-[#FFFDF7] dark:bg-[#192844] px-3 py-2 text-xs text-[#0A1D3B] dark:text-[#F1F5FB] flex items-center gap-2"
            >
              <Link2 className="h-4 w-4 text-[#B8860B] dark:text-[#E5BD59] shrink-0" />
              <span>
                <strong>Integração automática interempresa ativa:</strong> ao salvar, o sistema registrará automaticamente a{' '}
                <strong>{isPayable ? 'Conta a Receber' : 'Conta a Pagar'}</strong> correspondente em{' '}
                <strong>{matchedCounterpartCompany.nome}</strong> com sincronização de baixas, estornos e cancelamentos.
              </span>
            </div>
          )}

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => {
                resetBillForm();
                setShowBillForm(false);
              }}
              className="rounded-lg border border-[#CBD7E8] dark:border-[#1E3558] px-3 py-1.5 text-xs font-bold text-[#4A5E7A] dark:text-[#9DB2CE] cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              data-testid="portal-bill-submit-btn"
              className="rounded-lg apex-btn-primary px-4 py-1.5 text-xs font-extrabold cursor-pointer"
            >
              {editingBillId ? 'Salvar alterações' : 'Salvar conta'}
            </button>
          </div>
        </form>
      )}

      {/* Filter & Auto-sync Toggle */}
      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
        <div className="inline-flex items-center gap-1 rounded-lg bg-[#EEF3FA] dark:bg-[#132542] p-1">
          {(
            [
              ['todos', 'Todas'],
              ['aberto', 'Em aberto'],
              ['vencido', 'Vencidas'],
              ['quitado', isPayable ? 'Pagas' : 'Recebidas'],
            ] as const
          ).map(([val, label]) => (
            <button
              key={val}
              type="button"
              onClick={() => setBillStatusFilter(val)}
              className={`px-3 py-1 rounded-md text-xs font-bold transition cursor-pointer ${
                billStatusFilter === val
                  ? 'bg-white dark:bg-[#0D1B33] text-[#0A1D3B] dark:text-[#F1F5FB] shadow-xs'
                  : 'text-[#4A5E7A] dark:text-[#9DB2CE]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {canSyncCashFlow && effectiveCanEdit && (
          <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#4A5E7A] dark:text-[#9DB2CE] cursor-pointer select-none">
            <input
              type="checkbox"
              checked={syncToCashOnSettle}
              onChange={(e) => setSyncToCashOnSettle(e.target.checked)}
              className="h-3.5 w-3.5 accent-[#0A1D3B] dark:accent-[#E5BD59]"
            />
            <span>Ao dar baixa, lançar no Fluxo de Caixa</span>
          </label>
        )}
      </div>

      {/* Bills Table */}
      <div className="overflow-x-auto border-t border-[#E3EAF4] dark:border-[#1B3050] pt-2">
        {visibleBills.length > 0 ? (
          <table className="w-full text-sm border-collapse min-w-[640px]">
            <thead>
              <tr className="bg-[#EEF3FA] dark:bg-[#132542] text-left text-xs font-bold uppercase tracking-wider text-[#4A5E7A] dark:text-[#9DB2CE]">
                <th className="px-3.5 py-2.5">Vencimento</th>
                <th className="px-3.5 py-2.5">Descrição</th>
                <th className="px-3.5 py-2.5">{partyLabel}</th>
                <th className="px-3.5 py-2.5 text-right">Valor</th>
                <th className="px-3.5 py-2.5">Situação</th>
                <th className="px-3.5 py-2.5 text-right">Ações</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E3EAF4] dark:divide-[#1B3050]">
              {visibleBills.map((bill) => {
                const status = getBillStatus(bill, today);
                const paidAmt = getBillPaidAmount(bill);
                const remAmt = getBillRemainingAmount(bill);
                const isPaid = status === 'quitado';
                const isPartial = status === 'parcial';
                const isOverdue = status === 'vencido';
                const isCancelled = status === 'cancelado';
                const canSettleMore = !isCancelled && remAmt > 0;
                const canReverse = !isCancelled && paidAmt > 0;
                const isClientApexMirrored = bill.id.startsWith(
                  SYNCED_APEX_RECEIVABLE_CLIENT_PAYABLE_PREFIX,
                );
                const settledBy = resolveBillSettledBy(bill);
                const canEditThisBill =
                  effectiveCanEdit && !isCancelled && (!isClientApexMirrored || !isCompanyRestricted);
                const canCancelOrDeleteThisBill = !isClientApexMirrored || !isCompanyRestricted;
                return (
                  <tr
                    key={bill.id}
                    data-testid={`portal-bill-row-${bill.id}`}
                    className={`hover:bg-[#F4F7FC] dark:hover:bg-[#132542]/60 ${
                      isCancelled ? 'opacity-60' : ''
                    }`}
                  >
                    <td className="px-3.5 py-2.5 font-mono-num text-xs whitespace-nowrap">
                      {formatDate(bill.vencimento)}
                    </td>
                    <td className="px-3.5 py-2.5">
                      <div className="flex flex-wrap items-center gap-1.5 font-semibold text-[#0A1D3B] dark:text-[#F1F5FB]">
                        <span className={isCancelled ? 'line-through' : ''}>{bill.descricao}</span>
                        {isClientApexMirrored ? (
                          <span
                            data-testid="portal-bill-apex-contract-badge"
                            title="Cobrança integrada automaticamente do contrato / honorários APEX"
                            className="inline-flex items-center gap-1 text-[10px] font-bold text-[#0F766E] dark:text-[#5EEAD4]"
                          >
                            <Building2 className="h-3 w-3" />
                            Contrato APEX · Honorários
                          </span>
                        ) : (
                          bill.intercompanyOpId && (
                            <span
                              title={`Operação interempresa integrada (${bill.intercompanyOpId})`}
                              className="inline-flex items-center gap-1 text-[10px] font-mono-num font-bold text-[#9A6F10] dark:text-[#E5BD59]"
                            >
                              <Building2 className="h-3 w-3" />
                              Interempresa · {bill.intercompanyOpId}
                            </span>
                          )
                        )}
                      </div>
                      <div className="text-[11px] text-[#4A5E7A] dark:text-[#9DB2CE]">
                        {[bill.categoria, bill.documentoRef].filter(Boolean).join(' · ')}
                      </div>
                    </td>
                    <td className="px-3.5 py-2.5 text-xs text-[#4A5E7A] dark:text-[#9DB2CE]">
                      <div>{bill.contraparte || '—'}</div>
                      {bill.contraparteDoc && (
                        <div className="text-[10px] font-mono-num opacity-80">
                          {bill.contraparteDoc}
                        </div>
                      )}
                    </td>
                    <td className="px-3.5 py-2.5 text-right font-mono-num whitespace-nowrap">
                      <div className="font-bold text-[#0A1D3B] dark:text-[#F1F5FB]">
                        {brl(bill.valor)}
                      </div>
                      {isPartial && (
                        <div className="text-[10px] text-[#0E7A54] dark:text-[#34D399]">
                          Baixado: {brl(paidAmt)} · Rest.: {brl(remAmt)}
                        </div>
                      )}
                    </td>
                    <td className="px-3.5 py-2.5">
                      {isCancelled ? (
                        <StatusLabel tone="neutral" label="Cancelada" />
                      ) : isPaid ? (
                        <StatusLabel
                          tone="success"
                          label={`${settledStatusLabel} (${formatDate(bill.pagoEm || '')})`}
                          showCheck
                        />
                      ) : isPartial ? (
                        <StatusLabel
                          tone="warning"
                          label={`Parcial (${Math.round((paidAmt / Math.max(bill.valor, 0.01)) * 100)}%)`}
                        />
                      ) : isOverdue ? (
                        <StatusLabel tone="danger" label="Vencida" />
                      ) : (
                        <StatusLabel tone="warning" label="Em aberto" />
                      )}
                      {paidAmt > 0 && settledBy && (
                        <div
                          data-testid="portal-bill-settled-by"
                          className="mt-1 text-[11px] text-[#4A5E7A] dark:text-[#9DB2CE]"
                        >
                          Baixado por:{' '}
                          <strong className="text-[#0A1D3B] dark:text-[#F1F5FB]">
                            {settledBy}
                          </strong>
                        </div>
                      )}
                    </td>
                    <td className="px-3.5 py-2.5 text-right whitespace-nowrap">
                      <div className="inline-flex flex-wrap items-center justify-end gap-2">
                        {effectiveCanEdit && canSettleMore && (
                          <button
                            type="button"
                            data-testid="portal-bill-settle-btn"
                            onClick={() => openPortalBillSettleModal(bill)}
                            className="inline-flex items-center gap-1 text-xs font-bold text-[#0E7A54] dark:text-[#34D399] hover:underline cursor-pointer"
                          >
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            {isPartial ? 'Baixar restante' : settledActionLabel}
                          </button>
                        )}
                        {paidAmt > 0 && !isCancelled && (
                          <button
                            type="button"
                            data-testid="portal-bill-receipt-btn"
                            onClick={() => openPortalBillReceiptModal(bill)}
                            className="inline-flex items-center gap-1 text-xs font-bold text-[#0B5B53] dark:text-[#5EEAD4] hover:underline cursor-pointer"
                          >
                            <ReceiptText className="h-3.5 w-3.5" aria-hidden="true" />
                            Visualizar Recibo
                          </button>
                        )}
                        {canEditThisBill && (
                          <button
                            type="button"
                            data-testid="portal-bill-edit-btn"
                            onClick={() => handleEditBill(bill)}
                            className="inline-flex items-center gap-1 text-xs font-bold text-[#14366B] dark:text-[#8BB7F6] hover:underline cursor-pointer"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                            Editar
                          </button>
                        )}
                        {!isCancelled && (
                          <button
                            type="button"
                            data-testid="portal-bill-pdf-btn"
                            onClick={() => void handlePreviewBillPdf(bill)}
                            className="inline-flex items-center gap-1 text-xs font-bold text-[#8A6512] dark:text-[#E5BD59] hover:underline cursor-pointer"
                          >
                            <Eye className="h-3.5 w-3.5" />
                            Visualizar PDF
                          </button>
                        )}
                        {!isCancelled && (
                          <button
                            type="button"
                            data-testid="portal-bill-send-btn"
                            onClick={() => handleOpenSendBillModal(bill)}
                            className="inline-flex items-center gap-1 text-xs font-bold text-[#0F766E] dark:text-[#5EEAD4] hover:underline cursor-pointer"
                          >
                            <Send className="h-3.5 w-3.5" />
                            Enviar
                          </button>
                        )}
                        {effectiveCanEdit && canReverse && (
                          <button
                            type="button"
                            data-testid="portal-bill-reopen-btn"
                            onClick={() => void handleReverseBillSettlement(bill)}
                            className="inline-flex items-center gap-1 text-xs font-bold text-[#9A5B04] dark:text-[#F5D67B] hover:underline cursor-pointer"
                          >
                            <RotateCcw className="h-3.5 w-3.5" />
                            Estornar
                          </button>
                        )}
                        {effectiveCanEdit && !isCancelled && canCancelOrDeleteThisBill && (
                          <button
                            type="button"
                            data-testid="portal-bill-cancel-btn"
                            onClick={() => void handleCancelBill(bill)}
                            aria-label={`Cancelar conta ${bill.descricao}`}
                            title="Cancelar lançamento preservando histórico"
                            className="inline-flex items-center gap-1 text-xs font-bold text-[#5A6D88] dark:text-[#9DB2CE] hover:text-[#B4232C] hover:underline cursor-pointer"
                          >
                            <Ban className="h-3.5 w-3.5" />
                            Cancelar
                          </button>
                        )}
                        {effectiveCanDelete && canCancelOrDeleteThisBill && (
                          <button
                            type="button"
                            onClick={() => handleDeleteBill(bill)}
                            aria-label={`Excluir conta ${bill.descricao}`}
                            className="inline-flex items-center gap-1 text-xs font-bold text-[#B4232C] dark:text-[#F88B94] hover:underline cursor-pointer"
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
          <div className="py-8 text-center text-xs text-[#4A5E7A] dark:text-[#9DB2CE]">
            Nenhuma conta {isPayable ? 'a pagar' : 'a receber'} registrada para esta empresa.
          </div>
        )}
      </div>

      {/* Portal Bill Settle Confirmation & Receipt Options Modal (Supports Partial & Full Settlement) */}
      <Modal
        open={Boolean(settleBillTarget)}
        title={
          settleBillTarget
            ? settleBillConfirmStep
              ? 'Confirmar baixa da conta'
              : `${settleBillTarget.tipo === 'pagar' ? 'Baixar pagamento' : 'Baixar recebimento'} — ${settleBillTarget.descricao}`
            : ''
        }
        onClose={() => {
          setSettleBillTarget(null);
          setSettleBillConfirmStep(false);
        }}
        maxWidthClass="max-w-lg"
      >
        {settleBillTarget && (() => {
          const isPay = settleBillTarget.tipo === 'pagar';
          const remaining = getBillRemainingAmount(settleBillTarget);
          const alreadyPaid = getBillPaidAmount(settleBillTarget);
          const parsedAmount = Number(settleBillAmount.replace(',', '.'));
          const effectiveConfirmAmount =
            Number.isFinite(parsedAmount) && parsedAmount > 0
              ? Math.min(remaining, Number(parsedAmount.toFixed(2)))
              : remaining;
          const counterpartyLabel =
            settleBillTarget.contraparte?.trim() ||
            (isPay ? 'Fornecedor / Beneficiário' : 'Cliente / Pagador');
          const signParts: string[] = [];
          if (settleBillSigning.useManualSignature) signParts.push('assinatura manual');
          if (settleBillSigning.useDigitalCertificate) signParts.push('certificado digital A1');

          if (settleBillConfirmStep) {
            return (
              <SettlementConfirmationStep
                direction={isPay ? 'pagamento' : 'recebimento'}
                companyName={client.nome}
                description={settleBillTarget.descricao}
                counterpartyName={counterpartyLabel}
                amount={effectiveConfirmAmount}
                date={settleBillDate}
                forma={settleBillMethod}
                willGenerateReceipt={settleBillGenerateReceipt}
                signingLabel={signParts.join(' + ') || undefined}
                onBack={() => setSettleBillConfirmStep(false)}
                onConfirm={handleExecuteConfirmedPortalBillSettle}
              />
            );
          }

          return (
            <form onSubmit={handleRequestPortalBillSettleConfirm} className="space-y-3">
              <div className="rounded-xl border border-[#DCE5F2] dark:border-[#22314D] bg-[#F7FAFE] dark:bg-[#0A1424] p-3 text-xs space-y-1">
                <div className="font-bold text-[#0A1D3B] dark:text-[#F1F5FB]">
                  {client.nome} · {counterpartyLabel}
                </div>
                <div className="flex flex-wrap gap-x-4 gap-y-1 text-[#4A5E7A] dark:text-[#9DB2CE] font-mono-num">
                  <span>
                    Vencimento: <strong>{formatDate(settleBillTarget.vencimento)}</strong>
                  </span>
                  <span>
                    Total: <strong>{brl(settleBillTarget.valor)}</strong>
                  </span>
                  {alreadyPaid > 0 && (
                    <span>
                      Já baixado: <strong>{brl(alreadyPaid)}</strong>
                    </span>
                  )}
                  <span>
                    Saldo restante:{' '}
                    <strong className="text-[#0E7A54] dark:text-[#34D399]">
                      {brl(remaining)}
                    </strong>
                  </span>
                </div>
                {settleBillTarget.intercompanyOpId && (
                  <div className="pt-1 text-[11px] font-semibold text-[#9A6F10] dark:text-[#E5BD59]">
                    Operação interempresa ({settleBillTarget.intercompanyOpId}): esta baixa atualizará automaticamente a conta correspondente da outra empresa.
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                <label className="block font-bold text-[#4A5E7A] dark:text-[#9DB2CE]">
                  Valor da baixa (R$) *
                  <input
                    type="number"
                    step="0.01"
                    min="0.01"
                    max={remaining}
                    required
                    data-testid="portal-settle-input-amount"
                    value={settleBillAmount}
                    onChange={(e) => setSettleBillAmount(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-[#CBD7E8] dark:border-[#1E3558] bg-white dark:bg-[#0D1B33] px-2.5 py-2 text-sm font-mono-num text-[#0A1D3B] dark:text-[#F1F5FB]"
                  />
                </label>

                <label className="block font-bold text-[#4A5E7A] dark:text-[#9DB2CE]">
                  {isPay ? 'Data do pagamento *' : 'Data do recebimento *'}
                  <input
                    type="date"
                    required
                    data-testid="portal-settle-input-date"
                    value={settleBillDate}
                    onChange={(e) => setSettleBillDate(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-[#CBD7E8] dark:border-[#1E3558] bg-white dark:bg-[#0D1B33] px-2.5 py-2 text-sm font-mono-num text-[#0A1D3B] dark:text-[#F1F5FB]"
                  />
                </label>

                <label className="block font-bold text-[#4A5E7A] dark:text-[#9DB2CE]">
                  {isPay ? 'Forma de pagamento *' : 'Forma de recebimento *'}
                  <select
                    value={settleBillMethod}
                    onChange={(e) => setSettleBillMethod(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-[#CBD7E8] dark:border-[#1E3558] bg-white dark:bg-[#0D1B33] px-2.5 py-2 text-sm text-[#0A1D3B] dark:text-[#F1F5FB]"
                  >
                    {PAYMENT_METHODS.map((pm) => (
                      <option key={pm} value={pm}>
                        {pm}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <label className="block text-xs font-bold text-[#4A5E7A] dark:text-[#9DB2CE]">
                Observações do recibo / baixa (opcional)
                <textarea
                  rows={2}
                  value={settleBillNotes}
                  onChange={(e) => setSettleBillNotes(e.target.value)}
                  placeholder="Ex.: Baixa parcial ou quitação integral via transferência."
                  className="mt-1 w-full rounded-lg border border-[#CBD7E8] dark:border-[#1E3558] bg-white dark:bg-[#0D1B33] px-2.5 py-2 text-sm font-normal text-[#0A1D3B] dark:text-[#F1F5FB]"
                />
              </label>

              <div className="rounded-xl border border-[#DCE5F2] dark:border-[#22314D] bg-[#FAFBFD] dark:bg-[#0B172B] p-3 space-y-2.5">
                <label className="flex items-start gap-2.5 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    data-testid="portal-settle-generate-receipt-checkbox"
                    checked={settleBillGenerateReceipt}
                    onChange={(e) => setSettleBillGenerateReceipt(e.target.checked)}
                    className="mt-0.5 h-4 w-4 rounded accent-[#0E7A54] cursor-pointer shrink-0"
                  />
                  <div className="min-w-0">
                    <div className="text-xs font-extrabold text-[#0A1D3B] dark:text-[#F1F5FB]">
                      Gerar recibo para visualizar e assinar após confirmar a baixa
                    </div>
                    <p className="text-[11px] text-[#4A5E7A] dark:text-[#9DB2CE]">
                      Permite visualizar em tela, assinar (manual ou certificado A1/A3) e baixar o PDF com os dados de {client.nome}.
                    </p>
                  </div>
                </label>

                {settleBillGenerateReceipt && (
                  <DocumentSigningOptionsPanel
                    company={client}
                    provider={state.config.prest}
                    value={settleBillSigning}
                    onChange={setSettleBillSigning}
                    title="Opções de assinatura do recibo"
                    compact
                    testIdPrefix="portal-settle-sign"
                    onNotify={onNotify}
                  />
                )}
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => {
                    setSettleBillTarget(null);
                    setSettleBillConfirmStep(false);
                  }}
                  className="rounded-xl border border-[#CBD7E8] dark:border-[#1E3558] px-4 py-2 text-xs font-bold text-[#4A5E7A] dark:text-[#9DB2CE] cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  data-testid="portal-settle-continue-btn"
                  className="rounded-xl apex-btn-primary px-4 py-2 text-xs font-extrabold cursor-pointer"
                >
                  Continuar para confirmação
                </button>
              </div>
            </form>
          );
        })()}
      </Modal>

      <SettlementReceiptModal
        open={Boolean(portalReceiptModal)}
        state={state}
        context={portalReceiptModal?.context || null}
        justSettled={portalReceiptModal?.justSettled}
        initialSelection={portalReceiptModal?.initialSelection}
        onClose={() => setPortalReceiptModal(null)}
        onUpdateState={onUpdateState}
        onPreviewFile={onPreviewFile}
        onNotify={onNotify}
      />

      <FinancialSendModal
        open={Boolean(sendModalPayload)}
        payload={sendModalPayload}
        onClose={() => setSendModalPayload(null)}
        onNotify={onNotify}
      />

      <UnifiedReportModal
        open={reportModalOpen}
        state={state}
        reportKey={unifiedReportKey}
        context={unifiedReportContext}
        targetClientId={client.id}
        allowCompanySwitch={false}
        actorName={effectiveActorName}
        onClose={() => setReportModalOpen(false)}
        onUpdateState={readOnly ? undefined : onUpdateState}
        onPreviewFile={onPreviewFile}
        onNotify={onNotify}
      />
    </section>
  );
}
