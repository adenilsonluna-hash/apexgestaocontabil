import { FormEvent, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Building2,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  FileSearch,
  FileText,
  Filter,
  History,
  MessageSquareWarning,
  Plus,
  Send,
  ShieldCheck,
  UserCheck,
} from 'lucide-react';
import {
  AccountingIntakeCategory,
  AccountingIntakeRecord,
  AccountingSubView,
  AccountingWorkflowStatus,
  AppState,
  Client,
} from '../types/apex';
import { getEffectiveChartAccounts } from '../utils/accounting';
import {
  ACCOUNTING_INTAKE_CATEGORY_META,
  ACCOUNTING_WORKFLOW_META,
  buildCompanyCompetenceSummary,
  buildJournalEntryFromIntake,
  buildOfficeAccountingPendencies,
  CompanyAreaCardSummary,
  createAccountingIntake,
  OFFICE_PENDENCY_TYPE_LABELS,
  OfficePendencyType,
  suggestAccountingClassification,
  transitionAccountingIntake,
} from '../utils/accountingGovernance';
import { brl, formatDate, todayIso, uid } from '../utils/format';
import { PreviewTarget } from './FilePreviewModal';
import { Modal } from './Modal';
import { VoiceFormButton } from './VoiceFormButton';

interface AccountingCentralHubProps {
  state: AppState;
  selectedClientId: string;
  selectedClient: Client | null;
  competencia: string;
  onChangeCompetencia: (comp: string) => void;
  onSelectClient: (clientId: string) => void;
  actorName: string;
  onUpdateState: (updater: (prev: AppState) => AppState, auditAction?: string) => void;
  onPreviewFile: (target: PreviewTarget) => void;
  onNotify: (msg: string, isOk?: boolean) => void;
  onJumpAccountingTab: (tab: AccountingSubView) => void;
  onNavigateExternalModule?: (module: 'fiscal' | 'pessoal' | 'area' | 'gestao', clientId?: string) => void;
  hideCompetenciaInput?: boolean;
}

type CentralInnerTab = 'fila' | 'pendencias' | 'estrutura';

const ALL_CATEGORIES = Object.keys(ACCOUNTING_INTAKE_CATEGORY_META) as AccountingIntakeCategory[];
const ALL_STATUSES: AccountingWorkflowStatus[] = [
  'recebida',
  'aguardando_conferencia',
  'pendente_informacao',
  'em_conferencia',
  'aprovada',
  'processada',
  'corrigida_estornada',
];

const statusBadgeStyle = (status: AccountingWorkflowStatus): string => {
  const tone = ACCOUNTING_WORKFLOW_META[status].tone;
  if (tone === 'emerald') return 'bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800';
  if (tone === 'amber') return 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800';
  if (tone === 'rose') return 'bg-rose-50 text-rose-800 border-rose-200 dark:bg-rose-950/40 dark:text-rose-300 dark:border-rose-800';
  if (tone === 'teal') return 'bg-teal-50 text-teal-800 border-teal-200 dark:bg-teal-950/40 dark:text-teal-300 dark:border-teal-800';
  if (tone === 'indigo') return 'bg-indigo-50 text-indigo-800 border-indigo-200 dark:bg-indigo-950/40 dark:text-indigo-300 dark:border-indigo-800';
  if (tone === 'blue') return 'bg-sky-50 text-sky-800 border-sky-200 dark:bg-sky-950/40 dark:text-sky-300 dark:border-sky-800';
  return 'bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700';
};

export const AccountingCentralHub = ({
  state,
  selectedClientId,
  selectedClient,
  competencia,
  onChangeCompetencia,
  onSelectClient,
  actorName,
  onUpdateState,
  onPreviewFile,
  onNotify,
  onJumpAccountingTab,
  onNavigateExternalModule,
  hideCompetenciaInput = false,
}: AccountingCentralHubProps) => {
  const [innerTab, setInnerTab] = useState<CentralInnerTab>('fila');
  const [statusFilter, setStatusFilter] = useState<string>('abertas');
  const [originFilter, setOriginFilter] = useState<'todos' | 'cliente' | 'contador'>('todos');
  const [selectedIntakeId, setSelectedIntakeId] = useState<string | null>(null);

  // Office pendencies filters
  const [pendClientFilter, setPendClientFilter] = useState<string>('todas');
  const [pendRespFilter, setPendRespFilter] = useState<string>('todos');
  const [pendTypeFilter, setPendTypeFilter] = useState<string>('todos');

  // Review editor state for active intake
  const [editTitle, setEditTitle] = useState('');
  const [editValue, setEditValue] = useState('');
  const [editDate, setEditDate] = useState('');
  const [editDocRef, setEditDocRef] = useState('');
  const [editDesc, setEditDesc] = useState('');
  const [editDebitId, setEditDebitId] = useState('');
  const [editCreditId, setEditCreditId] = useState('');
  const [complementPrompt, setComplementPrompt] = useState('');
  const [syncToAuxiliaryModule, setSyncToAuxiliaryModule] = useState(true);

  // Direct accountant registration modal
  const [directModalOpen, setDirectModalOpen] = useState(false);
  const [dirCat, setDirCat] = useState<AccountingIntakeCategory>('despesa');
  const [dirDate, setDirDate] = useState(todayIso());
  const [dirTitle, setDirTitle] = useState('');
  const [dirValue, setDirValue] = useState('');
  const [dirCounterparty, setDirCounterparty] = useState('');
  const [dirDocRef, setDirDocRef] = useState('');
  const [dirDesc, setDirDesc] = useState('');

  const analyticAccounts = useMemo(
    () => getEffectiveChartAccounts(state.chartAccounts, selectedClientId).filter((a) => a.analitica),
    [state.chartAccounts, selectedClientId],
  );

  const clientIntakes = useMemo(
    () =>
      (state.accountingIntakes || [])
        .filter((i) => i.cli === selectedClientId && i.competencia === competencia)
        .sort((a, b) => b.enviadoEm.localeCompare(a.enviadoEm)),
    [state.accountingIntakes, selectedClientId, competencia],
  );

  const filteredQueue = useMemo(() => {
    return clientIntakes.filter((item) => {
      if (originFilter !== 'todos' && item.origemAtor !== originFilter) return false;
      if (statusFilter === 'abertas') {
        return item.status !== 'processada' && item.status !== 'corrigida_estornada';
      }
      if (statusFilter !== 'todos' && item.status !== statusFilter) return false;
      return true;
    });
  }, [clientIntakes, statusFilter, originFilter]);

  const activeIntake = useMemo(
    () => (state.accountingIntakes || []).find((i) => i.id === selectedIntakeId) || null,
    [state.accountingIntakes, selectedIntakeId],
  );

  const openIntakeReview = (intake: AccountingIntakeRecord) => {
    const suggested = suggestAccountingClassification(intake.categoria, analyticAccounts);
    setSelectedIntakeId(intake.id);
    setEditTitle(intake.titulo);
    setEditValue(String(intake.valor || ''));
    setEditDate(intake.dataEvento);
    setEditDocRef(intake.documentoRef || '');
    setEditDesc(intake.descricao || '');
    setEditDebitId(intake.debitAccountId || suggested.debitAccountId);
    setEditCreditId(intake.creditAccountId || suggested.creditAccountId);
    setComplementPrompt(intake.solicitacaoComplemento || '');
    setSyncToAuxiliaryModule(true);
  };

  const handleSaveUnprocessedEdits = (intake: AccountingIntakeRecord) => {
    if (intake.status === 'processada' || intake.status === 'corrigida_estornada') {
      onNotify('Informações já processadas não podem ser editadas diretamente. Utilize estorno formal no Diário.');
      return;
    }
    const val = Math.max(0, Number(String(editValue).replace(',', '.')) || 0);
    onUpdateState(
      (prev) => ({
        ...prev,
        accountingIntakes: (prev.accountingIntakes || []).map((r) =>
          r.id === intake.id
            ? {
                ...r,
                titulo: editTitle.trim() || r.titulo,
                valor: val,
                dataEvento: editDate || r.dataEvento,
                competencia: (editDate || r.dataEvento).slice(0, 7),
                documentoRef: editDocRef.trim() || undefined,
                descricao: editDesc.trim(),
                debitAccountId: editDebitId || r.debitAccountId,
                creditAccountId: editCreditId || r.creditAccountId,
              }
            : r,
        ),
      }),
      `Editou dados pré-processamento da informação "${editTitle.trim() || intake.titulo}"`,
    );
    onNotify('Alterações salvas antes do processamento.', true);
  };

  const handleTransitionStatus = (
    intake: AccountingIntakeRecord,
    toStatus: AccountingWorkflowStatus,
    extra?: { solicitacaoComplemento?: string; acao?: string },
  ) => {
    const val = Math.max(0, Number(String(editValue).replace(',', '.')) || intake.valor);
    const prepared: AccountingIntakeRecord =
      intake.status !== 'processada' && intake.status !== 'corrigida_estornada'
        ? {
            ...intake,
            titulo: editTitle.trim() || intake.titulo,
            valor: val,
            dataEvento: editDate || intake.dataEvento,
            documentoRef: editDocRef.trim() || undefined,
            descricao: editDesc.trim(),
            debitAccountId: editDebitId || intake.debitAccountId,
            creditAccountId: editCreditId || intake.creditAccountId,
          }
        : intake;

    const res = transitionAccountingIntake(prepared, {
      toStatus,
      usuario: actorName,
      papel: 'contador',
      acao: extra?.acao,
      solicitacaoComplemento: extra?.solicitacaoComplemento,
      debitAccountId: editDebitId || prepared.debitAccountId,
      creditAccountId: editCreditId || prepared.creditAccountId,
    });

    if (!res.ok) {
      onNotify(res.error);
      return;
    }

    const shouldCreatePortalRequest =
      toStatus === 'pendente_informacao' && Boolean(extra?.solicitacaoComplemento?.trim());

    onUpdateState(
      (prev) => {
        const nextIntakes = (prev.accountingIntakes || []).map((r) =>
          r.id === intake.id ? res.record : r,
        );
        if (!shouldCreatePortalRequest) {
          return {
            ...prev,
            accountingIntakes: nextIntakes,
          };
        }
        const requestTitle = `Complemento: ${prepared.titulo}`;
        const existingPending = (prev.docRequests || []).some(
          (req) =>
            req.cli === intake.cli &&
            req.status === 'pendente' &&
            req.titulo === requestTitle,
        );
        return {
          ...prev,
          accountingIntakes: nextIntakes,
          docRequests: existingPending
            ? prev.docRequests
            : [
                ...(prev.docRequests || []),
                {
                  id: uid(),
                  cli: intake.cli,
                  titulo: requestTitle,
                  tipoId: 'outros',
                  observacao: extra?.solicitacaoComplemento?.trim(),
                  status: 'pendente' as const,
                  criadoEm: todayIso(),
                },
              ],
        };
      },
      `Alterou situação de "${prepared.titulo}" para ${ACCOUNTING_WORKFLOW_META[toStatus].label}`,
    );
    onNotify(
      shouldCreatePortalRequest
        ? 'Solicitação enviada para Pendências na Área do Cliente.'
        : `Situação atualizada para "${ACCOUNTING_WORKFLOW_META[toStatus].label}".`,
      true,
    );
  };

  const handleApproveAndProcess = (intake: AccountingIntakeRecord) => {
    const val = Math.max(0, Number(String(editValue).replace(',', '.')) || intake.valor);
    const prepared: AccountingIntakeRecord = {
      ...intake,
      titulo: editTitle.trim() || intake.titulo,
      valor: val,
      dataEvento: editDate || intake.dataEvento,
      competencia: (editDate || intake.dataEvento).slice(0, 7),
      documentoRef: editDocRef.trim() || undefined,
      descricao: editDesc.trim(),
      debitAccountId: editDebitId || intake.debitAccountId,
      creditAccountId: editCreditId || intake.creditAccountId,
    };

    // Step 1: Ensure approved status first (respects 7-stage state machine!)
    let approvedRecord = prepared;
    if (prepared.status !== 'aprovada') {
      const toApproved = transitionAccountingIntake(prepared, {
        toStatus: 'aprovada',
        usuario: actorName,
        papel: 'contador',
        acao: 'Conferido e aprovado pelo contador para contabilização',
        debitAccountId: editDebitId,
        creditAccountId: editCreditId,
      });
      if (!toApproved.ok) {
        onNotify(toApproved.error);
        return;
      }
      approvedRecord = toApproved.record;
    }

    const meta = ACCOUNTING_INTAKE_CATEGORY_META[approvedRecord.categoria];
    const shouldGenerateJournal = approvedRecord.valor > 0 && (meta.generatesAccountingEntry || (editDebitId && editCreditId));
    let createdJournalId: string | undefined;
    let journalEntryToAdd = null;

    if (shouldGenerateJournal) {
      const nextSeq =
        (state.journalEntries || []).filter((j) => j.cli === approvedRecord.cli).length + 1;
      const built = buildJournalEntryFromIntake(approvedRecord, {
        debitAccountId: editDebitId || approvedRecord.debitAccountId || '',
        creditAccountId: editCreditId || approvedRecord.creditAccountId || '',
        processadoPor: actorName,
        aprovadoPor: approvedRecord.aprovadoPor || actorName,
        conferidoPor: approvedRecord.conferidoPor || actorName,
        numero: String(nextSeq).padStart(4, '0'),
        chartAccounts: analyticAccounts,
      });
      if (!built.ok) {
        onNotify(built.error);
        return;
      }
      journalEntryToAdd = built.entry;
      createdJournalId = built.entry.id;
    }

    // Step 2: Transition approved -> processada
    let linkedRef: string | undefined;
    if (syncToAuxiliaryModule) {
      if (approvedRecord.categoria === 'conta_pagar' || approvedRecord.categoria === 'conta_receber') {
        linkedRef = 'Contas a Pagar/Receber da Empresa';
      } else if (approvedRecord.categoria === 'contratacao_desligamento') {
        linkedRef = 'Departamento Pessoal (Solicitações DP)';
      } else if (approvedRecord.categoria === 'venda' || approvedRecord.categoria === 'recebimento' || approvedRecord.categoria === 'despesa' || approvedRecord.categoria === 'pagamento') {
        linkedRef = 'Livro Caixa / Escrituração';
      }
    }

    const toProcessed = transitionAccountingIntake(approvedRecord, {
      toStatus: 'processada',
      usuario: actorName,
      papel: 'contador',
      acao: createdJournalId
        ? 'Processado e contabilizado no Livro Diário com rastreabilidade completa'
        : 'Processado e encaminhado ao módulo operacional correspondente',
      journalEntryId: createdJournalId,
      linkedModuleRef: linkedRef,
    });
    if (!toProcessed.ok) {
      onNotify(toProcessed.error);
      return;
    }

    onUpdateState(
      (prev) => {
        const nextJournals = journalEntryToAdd
          ? [journalEntryToAdd, ...(prev.journalEntries || [])]
          : prev.journalEntries || [];

        let nextBills = prev.clientFinancialBills || [];
        let nextBookkeeping = prev.bookkeepingEntries || [];
        let nextHrRequests = prev.hrRequests || [];

        if (syncToAuxiliaryModule) {
          const nowIso = new Date().toISOString();
          if (
            (approvedRecord.categoria === 'conta_pagar' || approvedRecord.categoria === 'conta_receber') &&
            approvedRecord.valor > 0
          ) {
            nextBills = [
              {
                id: uid(),
                cli: approvedRecord.cli,
                tipo: approvedRecord.categoria === 'conta_pagar' ? 'pagar' : 'receber',
                descricao: approvedRecord.titulo,
                contraparte: approvedRecord.contraparte || '',
                categoria: ACCOUNTING_INTAKE_CATEGORY_META[approvedRecord.categoria].label,
                vencimento: approvedRecord.dataEvento,
                valor: approvedRecord.valor,
                pagoEm: null,
                formaPagamento: approvedRecord.formaPagamento,
                documentoRef: approvedRecord.documentoRef,
                observacoes: approvedRecord.descricao,
                origem: approvedRecord.origemAtor === 'cliente' ? 'empresa' : 'escritorio',
                criadoPor: approvedRecord.enviadoPor,
                atualizadoEm: nowIso,
              },
              ...nextBills,
            ];
          } else if (approvedRecord.categoria === 'contratacao_desligamento') {
            const isTermination = /deslig|rescis|demiss/i.test(
              `${approvedRecord.titulo} ${approvedRecord.descricao}`,
            );
            nextHrRequests = [
              {
                id: uid(),
                cli: approvedRecord.cli,
                tipo: isTermination ? 'rescisao' : 'admissao',
                funcionarioNome: approvedRecord.contraparte || approvedRecord.titulo,
                dataPrevista: approvedRecord.dataEvento,
                observacoes: approvedRecord.descricao || approvedRecord.titulo,
                anexos: [],
                status: 'em_analise',
                solicitadoPor: approvedRecord.origemAtor === 'cliente' ? 'empresa' : 'escritorio',
                solicitanteNome: approvedRecord.enviadoPor,
                criadoEm: nowIso,
                responsavelEscritorio: actorName,
              },
              ...nextHrRequests,
            ];
          } else if (
            (approvedRecord.categoria === 'recebimento' ||
              approvedRecord.categoria === 'pagamento' ||
              approvedRecord.categoria === 'despesa') &&
            approvedRecord.valor > 0
          ) {
            nextBookkeeping = [
              {
                id: uid(),
                cli: approvedRecord.cli,
                data: approvedRecord.dataEvento,
                competencia: approvedRecord.competencia,
                tipo: approvedRecord.categoria === 'recebimento' ? 'entrada' : 'saida',
                status: 'efetivado',
                categoria: ACCOUNTING_INTAKE_CATEGORY_META[approvedRecord.categoria].label,
                descricao: approvedRecord.titulo,
                contraparte: approvedRecord.contraparte,
                valor: approvedRecord.valor,
                forma: approvedRecord.formaPagamento || 'Transferência',
                documentoRef: approvedRecord.documentoRef,
                origem: approvedRecord.origemAtor === 'cliente' ? 'empresa' : 'escritorio',
                observacoes: approvedRecord.descricao,
              },
              ...nextBookkeeping,
            ];
          }
        }

        return {
          ...prev,
          accountingIntakes: (prev.accountingIntakes || []).map((r) =>
            r.id === intake.id ? toProcessed.record : r,
          ),
          journalEntries: nextJournals,
          clientFinancialBills: nextBills,
          bookkeepingEntries: nextBookkeeping,
          hrRequests: nextHrRequests,
        };
      },
      `Aprovou e processou informação contábil "${approvedRecord.titulo}" (${brl(approvedRecord.valor)})`,
    );

    setSelectedIntakeId(null);
    onNotify(
      createdJournalId
        ? 'Informação aprovada, processada e contabilizada no Livro Diário! Balancete, DRE e Balanço atualizados.'
        : 'Informação aprovada e integrada ao módulo correspondente!',
      true,
    );
  };

  const handleCreateDirectAccountantIntake = (e: FormEvent) => {
    e.preventDefault();
    if (!selectedClientId) {
      onNotify('Selecione uma empresa antes de registrar uma informação.');
      return;
    }
    const cleanTitle = dirTitle.trim();
    const numericVal = Math.max(0, Number(String(dirValue).replace(',', '.')) || 0);
    if (!cleanTitle) {
      onNotify('Informe o título/descrição da movimentação.');
      return;
    }

    const rec = createAccountingIntake({
      cli: selectedClientId,
      dataEvento: dirDate,
      competencia: dirDate.slice(0, 7) || competencia,
      categoria: dirCat,
      titulo: cleanTitle,
      descricao: dirDesc.trim() || cleanTitle,
      valor: numericVal,
      contraparte: dirCounterparty,
      documentoRef: dirDocRef,
      origemAtor: 'contador',
      enviadoPor: actorName,
      responsavel: selectedClient?.responsavelContabil || actorName,
      chartAccounts: analyticAccounts,
    });

    onUpdateState(
      (prev) => ({
        ...prev,
        accountingIntakes: [rec, ...(prev.accountingIntakes || [])],
      }),
      `Contador registrou informação direta para ${selectedClient?.nome || 'empresa'}: ${cleanTitle}`,
    );

    setDirectModalOpen(false);
    setDirTitle('');
    setDirValue('');
    setDirCounterparty('');
    setDirDocRef('');
    setDirDesc('');
    openIntakeReview(rec);
    onNotify('Informação registrada diretamente pelo contador. Classifique e processe abaixo.', true);
  };

  // Multi-company office pendencies
  const officePendencies = useMemo(
    () => buildOfficeAccountingPendencies(state, competencia, todayIso()),
    [state, competencia],
  );

  const uniqueResponsibles = useMemo(
    () => Array.from(new Set(officePendencies.map((p) => p.responsavel).filter(Boolean))).sort(),
    [officePendencies],
  );

  const filteredPendencies = useMemo(
    () =>
      officePendencies.filter((p) => {
        if (pendClientFilter !== 'todas' && p.clientId !== pendClientFilter) return false;
        if (pendRespFilter !== 'todos' && p.responsavel !== pendRespFilter) return false;
        if (pendTypeFilter !== 'todos' && p.tipo !== pendTypeFilter) return false;
        return true;
      }),
    [officePendencies, pendClientFilter, pendRespFilter, pendTypeFilter],
  );

  const companyAreas: CompanyAreaCardSummary[] = useMemo(
    () => (selectedClientId ? buildCompanyCompetenceSummary(state, selectedClientId, competencia) : []),
    [state, selectedClientId, competencia],
  );

  const selectedCompanyPendencies = useMemo(
    () =>
      officePendencies.filter(
        (p) => p.clientId === selectedClientId && p.tipo !== 'competencia_fechada',
      ),
    [officePendencies, selectedClientId],
  );

  const handleAreaClick = (area: CompanyAreaCardSummary) => {
    if (area.targetAction === 'fila_conferencia') {
      setInnerTab('fila');
    } else if (area.targetAction === 'diario') {
      onJumpAccountingTab('lancamentos');
    } else if (area.targetAction === 'ofx') {
      onJumpAccountingTab('ofx');
    } else if (area.targetAction === 'demonstracoes') {
      onJumpAccountingTab('relatorios');
    } else if (area.targetAction === 'fechamento' || area.targetAction === 'enquadramento') {
      onJumpAccountingTab('fechamento');
    } else if (area.targetAction === 'fiscal' && onNavigateExternalModule) {
      onNavigateExternalModule('fiscal', selectedClientId);
    } else if (area.targetAction === 'pessoal' && onNavigateExternalModule) {
      onNavigateExternalModule('pessoal', selectedClientId);
    } else if (area.targetAction === 'area_docs' && onNavigateExternalModule) {
      onNavigateExternalModule('area', selectedClientId);
    }
  };

  const openQueueCount = clientIntakes.filter(
    (i) => i.status !== 'processada' && i.status !== 'corrigida_estornada',
  ).length;
  const highPriorityOfficeCount = officePendencies.filter((p) => p.prioridade === 'alta').length;

  return (
    <div className="space-y-4" data-testid="accounting-central-hub">
      {/* Secondary view switch + Direct Entry CTA (unified with AccountingView sub-bars) */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex flex-wrap items-center gap-0.5 rounded-xl bg-[#F1F3F9] dark:bg-[#17263F] p-1 border border-[#E0E4EC] dark:border-[#22314D]">
          <button
            type="button"
            onClick={() => setInnerTab('fila')}
            data-testid="central-tab-fila"
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition cursor-pointer whitespace-nowrap ${
              innerTab === 'fila'
                ? 'bg-white dark:bg-[#111F36] text-[#0B1F40] dark:text-[#F1F3F8] shadow-xs'
                : 'text-[#4B5A73] dark:text-[#B3BFD3] hover:text-[#0B1F40] dark:hover:text-[#F1F3F8]'
            }`}
          >
            <ClipboardCheck className="h-3.5 w-3.5" />
            Fila de Conferência
            {openQueueCount > 0 && (
              <span className="font-mono-num text-[11px] opacity-80">({openQueueCount})</span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setInnerTab('pendencias')}
            data-testid="central-tab-pendencias"
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition cursor-pointer whitespace-nowrap ${
              innerTab === 'pendencias'
                ? 'bg-white dark:bg-[#111F36] text-[#0B1F40] dark:text-[#F1F3F8] shadow-xs'
                : 'text-[#4B5A73] dark:text-[#B3BFD3] hover:text-[#0B1F40] dark:hover:text-[#F1F3F8]'
            }`}
          >
            <AlertTriangle className="h-3.5 w-3.5" />
            Pendências do Escritório
            {highPriorityOfficeCount > 0 && (
              <span className="font-mono-num text-[11px] opacity-80">({highPriorityOfficeCount})</span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setInnerTab('estrutura')}
            data-testid="central-tab-estrutura"
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition cursor-pointer whitespace-nowrap ${
              innerTab === 'estrutura'
                ? 'bg-white dark:bg-[#111F36] text-[#0B1F40] dark:text-[#F1F3F8] shadow-xs'
                : 'text-[#4B5A73] dark:text-[#B3BFD3] hover:text-[#0B1F40] dark:hover:text-[#F1F3F8]'
            }`}
          >
            <Building2 className="h-3.5 w-3.5" />
            Visão da Empresa
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {!hideCompetenciaInput && (
            <label className="inline-flex items-center gap-1.5 text-xs font-bold text-[#475569] dark:text-[#A9BBD4]">
              <span>Competência:</span>
              <input
                type="month"
                value={competencia}
                onChange={(e) => onChangeCompetencia(e.target.value)}
                data-testid="central-competencia-input"
                className="rounded-lg border border-[#D8E0EC] dark:border-[#243656] bg-[#F8FAFD] dark:bg-[#0A1424] px-2.5 py-1.5 text-xs font-mono-num font-bold text-[#0B1F40] dark:text-white"
              />
            </label>
          )}
          <button
            type="button"
            onClick={() => {
              setDirDate(`${competencia}-10`);
              setDirectModalOpen(true);
            }}
            data-testid="btn-direct-accountant-intake"
            className="inline-flex items-center gap-1.5 rounded-lg apex-btn-gold px-3 py-1.5 text-xs font-extrabold cursor-pointer whitespace-nowrap"
          >
            <Plus className="h-3.5 w-3.5" />
            Registrar informação
          </button>
        </div>
      </div>

      {/* TAB A: Fila de Conferência & Fluxo de 7 Etapas */}
      {innerTab === 'fila' && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
          <div className="xl:col-span-7 space-y-3">
            {/* Compact KPI Strip */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              {[
                {
                  label: 'Recebidas / Fila',
                  val: clientIntakes.filter((i) => i.status === 'recebida' || i.status === 'aguardando_conferencia').length,
                  tone: 'text-[#0B1F40] dark:text-white',
                },
                {
                  label: 'Em Conferência',
                  val: clientIntakes.filter((i) => i.status === 'em_conferencia' || i.status === 'aprovada').length,
                  tone: 'text-indigo-700 dark:text-indigo-300',
                },
                {
                  label: 'Aguardando Cliente',
                  val: clientIntakes.filter((i) => i.status === 'pendente_informacao').length,
                  tone: 'text-amber-700 dark:text-amber-300',
                },
                {
                  label: 'Processadas',
                  val: clientIntakes.filter((i) => i.status === 'processada').length,
                  tone: 'text-emerald-700 dark:text-emerald-300',
                },
              ].map((kpi) => (
                <div
                  key={kpi.label}
                  className="rounded-xl border border-[#DCE3EE] dark:border-[#1E2E4A] bg-white dark:bg-[#0D192D] p-3"
                >
                  <div className="text-[11px] font-bold text-[#64748B] dark:text-[#8FA4C2]">{kpi.label}</div>
                  <div className={`font-mono-num text-xl font-extrabold mt-0.5 ${kpi.tone}`}>{kpi.val}</div>
                </div>
              ))}
            </div>

            {/* Filters + Queue List */}
            <div className="rounded-xl border border-[#DCE3EE] dark:border-[#1E2E4A] bg-white dark:bg-[#0D192D] overflow-hidden">
              <div className="px-4 py-3 border-b border-[#E5ECF5] dark:border-[#1E2E4A] flex flex-wrap items-center justify-between gap-2">
                <div className="text-sm font-extrabold text-[#0B1F40] dark:text-white">
                  Fila de Conferência — {selectedClient?.nome || 'Selecione uma empresa'} ({competencia})
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <select
                    value={statusFilter}
                    onChange={(e) => setStatusFilter(e.target.value)}
                    className="rounded-lg border border-[#D8E0EC] dark:border-[#243656] bg-[#F8FAFD] dark:bg-[#0A1424] px-2.5 py-1 text-xs font-semibold"
                  >
                    <option value="abertas">Em aberto (não processadas)</option>
                    <option value="todos">Todas as 7 etapas</option>
                    {ALL_STATUSES.map((st) => (
                      <option key={st} value={st}>
                        {ACCOUNTING_WORKFLOW_META[st].label}
                      </option>
                    ))}
                  </select>
                  <select
                    value={originFilter}
                    onChange={(e) => setOriginFilter(e.target.value as 'todos' | 'cliente' | 'contador')}
                    className="rounded-lg border border-[#D8E0EC] dark:border-[#243656] bg-[#F8FAFD] dark:bg-[#0A1424] px-2.5 py-1 text-xs font-semibold"
                  >
                    <option value="todos">Todas origens</option>
                    <option value="cliente">Portal do Cliente</option>
                    <option value="contador">Registrado pelo Contador</option>
                  </select>
                </div>
              </div>

              {filteredQueue.length === 0 ? (
                <div className="p-8 text-center space-y-2">
                  <div className="text-xs font-semibold text-[#5B6B85] dark:text-[#9BB0CC]">
                    Nenhuma informação neste filtro para {selectedClient?.nome || 'a empresa'} em {competencia}.
                  </div>
                  <p className="text-[11px] text-[#7D8DA6]">
                    Lançamentos encaminhados para conferência técnica aparecem aqui, ou clique em “Registrar informação” para lançar direto.
                  </p>
                </div>
              ) : (
                <div className="divide-y divide-[#EDF2F7] dark:divide-[#1A2942]">
                  {filteredQueue.map((item) => {
                    const isSelected = activeIntake?.id === item.id;
                    const catMeta = ACCOUNTING_INTAKE_CATEGORY_META[item.categoria];
                    const stMeta = ACCOUNTING_WORKFLOW_META[item.status];
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => openIntakeReview(item)}
                        data-testid={`intake-row-${item.id}`}
                        className={`w-full text-left px-4 py-3 transition flex flex-col sm:flex-row sm:items-center justify-between gap-2 cursor-pointer ${
                          isSelected
                            ? 'bg-[#EEF4FC] dark:bg-[#132542]'
                            : 'hover:bg-[#F9FBFE] dark:hover:bg-[#102038]/60'
                        }`}
                      >
                        <div className="min-w-0 space-y-0.5">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-xs font-extrabold text-[#0B1F40] dark:text-white truncate">
                              {item.titulo}
                            </span>
                            <span
                              className={`inline-flex items-center rounded border px-1.5 py-0.5 text-[10px] font-bold ${statusBadgeStyle(item.status)}`}
                            >
                              {stMeta.label}
                            </span>
                          </div>
                          <div className="text-[11px] text-[#5B6B85] dark:text-[#9BB0CC] flex flex-wrap items-center gap-x-2">
                            <span>{catMeta.label}</span>
                            <span>·</span>
                            <span className="font-mono-num">{formatDate(item.dataEvento)}</span>
                            <span>·</span>
                            <span>
                              Origem:{' '}
                              <strong className="text-[#0B1F40] dark:text-[#E2EAF5]">
                                {item.origemAtor === 'cliente' ? 'Portal do Cliente' : 'Contador'}
                              </strong>
                            </span>
                            {item.anexoNome && (
                              <>
                                <span>·</span>
                                <span className="text-[#0B1F40] dark:text-[#F0C85B]">Anexo</span>
                              </>
                            )}
                          </div>
                        </div>
                        <div className="text-right shrink-0">
                          <div className="font-mono-num text-sm font-extrabold text-[#0B1F40] dark:text-white">
                            {item.valor > 0 ? brl(item.valor) : 'Documento'}
                          </div>
                          <div className="text-[10px] text-[#64748B] uppercase font-bold">
                            Área: {item.areaDestino}
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </div>

          {/* Right Panel: Accountant Conference, Classification, Approval & Immutable Audit Trail */}
          <div className="xl:col-span-5">
            {!activeIntake ? (
              <div className="rounded-xl border border-[#DCE3EE] dark:border-[#1E2E4A] bg-white dark:bg-[#0D192D] p-6 text-center space-y-2">
                <FileSearch className="h-8 w-8 mx-auto text-[#94A3B8]" />
                <h4 className="text-sm font-extrabold text-[#0B1F40] dark:text-white">
                  Selecione um item da fila para conferir
                </h4>
                <p className="text-xs text-[#64748B] dark:text-[#94A3B8]">
                  Revise o documento, ajuste a classificação contábil (Débito e Crédito), solicite documentos nas Pendências do Portal ou aprove e processe diretamente para o Livro Diário.
                </p>
              </div>
            ) : (
              <div
                className="rounded-xl border border-[#DCE3EE] dark:border-[#1E2E4A] bg-white dark:bg-[#0D192D] p-4 space-y-4"
                data-testid="intake-review-panel"
              >
                <div className="flex items-start justify-between gap-2 pb-3 border-b border-[#E5ECF5] dark:border-[#1E2E4A]">
                  <div>
                    <div className="text-[11px] font-bold uppercase tracking-wider text-[#64748B]">
                      Conferência Técnica · {ACCOUNTING_INTAKE_CATEGORY_META[activeIntake.categoria].label}
                    </div>
                    <h4 className="text-sm font-extrabold text-[#0B1F40] dark:text-white mt-0.5">
                      {activeIntake.titulo}
                    </h4>
                    <div className="text-[11px] text-[#5B6B85] dark:text-[#9BB0CC] mt-0.5">
                      Enviado por <strong>{activeIntake.enviadoPor}</strong> em{' '}
                      {new Date(activeIntake.enviadoEm).toLocaleString('pt-BR')}
                    </div>
                  </div>
                  <span
                    className={`rounded border px-2 py-0.5 text-[11px] font-bold shrink-0 ${statusBadgeStyle(activeIntake.status)}`}
                  >
                    {ACCOUNTING_WORKFLOW_META[activeIntake.status].label}
                  </span>
                </div>

                {activeIntake.anexoId && (
                  <div className="rounded-lg border border-[#DCE3EE] dark:border-[#243656] bg-[#F8FAFD] dark:bg-[#0A1424] px-3 py-2 flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0 text-xs">
                      <FileText className="h-4 w-4 text-[#D4A437] shrink-0" />
                      <span className="font-semibold truncate">{activeIntake.anexoNome || 'Comprovante anexado'}</span>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        onPreviewFile({
                          mode: 'preview',
                          name: activeIntake.anexoNome || activeIntake.titulo,
                          url: '',
                          aid: activeIntake.anexoId,
                        })
                      }
                      className="rounded-md bg-[#0B1F40] text-white px-2.5 py-1 text-[11px] font-bold cursor-pointer shrink-0"
                    >
                      Visualizar
                    </button>
                  </div>
                )}

                {activeIntake.respostaCliente && (
                  <div className="rounded-lg border border-sky-200 dark:border-sky-800 bg-sky-50/70 dark:bg-sky-950/30 p-2.5 text-xs">
                    <div className="font-bold text-sky-900 dark:text-sky-200">Resposta do cliente:</div>
                    <div className="text-sky-800 dark:text-sky-300 mt-0.5">{activeIntake.respostaCliente}</div>
                  </div>
                )}

                {activeIntake.status === 'processada' || activeIntake.status === 'corrigida_estornada' ? (
                  <div className="rounded-lg border border-emerald-200 dark:border-emerald-800 bg-emerald-50/70 dark:bg-emerald-950/25 p-3 space-y-1.5 text-xs">
                    <div className="flex items-center gap-1.5 font-extrabold text-emerald-900 dark:text-emerald-200">
                      <ShieldCheck className="h-4 w-4" />
                      Registro definitivo — edição direta bloqueada
                    </div>
                    <div className="text-emerald-800 dark:text-emerald-300">
                      Processado por <strong>{activeIntake.processadoPor || actorName}</strong>.
                      {activeIntake.linkedModuleRef ? ` Integrado também em: ${activeIntake.linkedModuleRef}.` : ''}
                    </div>
                    {activeIntake.journalEntryId && (
                      <button
                        type="button"
                        onClick={() => onJumpAccountingTab('lancamentos')}
                        className="mt-1 inline-flex items-center gap-1 font-bold text-[#0B1F40] dark:text-[#F0C85B] underline cursor-pointer"
                      >
                        Abrir lançamento no Livro Diário
                        <ArrowRight className="h-3 w-3" />
                      </button>
                    )}
                  </div>
                ) : (
                  <div className="space-y-3">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <label className="block text-[11px] font-bold text-[#475569] dark:text-[#A9BBD4]">
                        Histórico / Título
                        <input
                          value={editTitle}
                          onChange={(e) => setEditTitle(e.target.value)}
                          className="mt-1 w-full rounded-lg border border-[#D8E0EC] dark:border-[#243656] bg-[#F8FAFD] dark:bg-[#0A1424] px-2.5 py-1.5 text-xs"
                        />
                      </label>
                      <label className="block text-[11px] font-bold text-[#475569] dark:text-[#A9BBD4]">
                        Valor (R$)
                        <input
                          type="number"
                          step="0.01"
                          value={editValue}
                          onChange={(e) => setEditValue(e.target.value)}
                          className="mt-1 w-full rounded-lg border border-[#D8E0EC] dark:border-[#243656] bg-[#F8FAFD] dark:bg-[#0A1424] px-2.5 py-1.5 text-xs font-mono-num"
                        />
                      </label>
                      <label className="block text-[11px] font-bold text-[#475569] dark:text-[#A9BBD4]">
                        Data contábil
                        <input
                          type="date"
                          value={editDate}
                          onChange={(e) => setEditDate(e.target.value)}
                          className="mt-1 w-full rounded-lg border border-[#D8E0EC] dark:border-[#243656] bg-[#F8FAFD] dark:bg-[#0A1424] px-2.5 py-1.5 text-xs font-mono-num"
                        />
                      </label>
                      <label className="block text-[11px] font-bold text-[#475569] dark:text-[#A9BBD4]">
                        Documento ref.
                        <input
                          value={editDocRef}
                          onChange={(e) => setEditDocRef(e.target.value)}
                          className="mt-1 w-full rounded-lg border border-[#D8E0EC] dark:border-[#243656] bg-[#F8FAFD] dark:bg-[#0A1424] px-2.5 py-1.5 text-xs"
                        />
                      </label>
                    </div>

                    {/* Technical Double-Entry Classification (Accountant Only) */}
                    <div className="rounded-lg border border-[#DCE3EE] dark:border-[#243656] bg-[#F8FAFD] dark:bg-[#0A1424] p-3 space-y-2.5">
                      <div className="text-[11px] font-extrabold uppercase tracking-wider text-[#0B1F40] dark:text-[#F0C85B]">
                        Classificação Contábil (Partida Dobrada)
                      </div>
                      <label className="block text-[11px] font-bold text-[#475569] dark:text-[#A9BBD4]">
                        Conta de Débito (D)
                        <select
                          value={editDebitId}
                          onChange={(e) => setEditDebitId(e.target.value)}
                          data-testid="review-debit-select"
                          className="mt-1 w-full rounded-lg border border-[#D8E0EC] dark:border-[#243656] bg-white dark:bg-[#0D192D] px-2.5 py-1.5 text-xs"
                        >
                          {analyticAccounts.map((a) => (
                            <option key={a.id} value={a.id}>
                              {a.codigo} — {a.nome}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label className="block text-[11px] font-bold text-[#475569] dark:text-[#A9BBD4]">
                        Conta de Crédito (C)
                        <select
                          value={editCreditId}
                          onChange={(e) => setEditCreditId(e.target.value)}
                          data-testid="review-credit-select"
                          className="mt-1 w-full rounded-lg border border-[#D8E0EC] dark:border-[#243656] bg-white dark:bg-[#0D192D] px-2.5 py-1.5 text-xs"
                        >
                          {analyticAccounts.map((a) => (
                            <option key={a.id} value={a.id}>
                              {a.codigo} — {a.nome}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label className="flex items-center gap-2 text-[11px] font-semibold text-[#334155] dark:text-[#C5D2E6] cursor-pointer">
                        <input
                          type="checkbox"
                          checked={syncToAuxiliaryModule}
                          onChange={(e) => setSyncToAuxiliaryModule(e.target.checked)}
                          className="h-3.5 w-3.5 accent-[#0B1F40]"
                        />
                        Integrar automaticamente ao módulo auxiliar correspondente (sem duplicar)
                      </label>
                    </div>

                    {/* Request Complement to Client (routed directly to Portal Pendências) */}
                    <div className="space-y-1.5">
                      <label className="block text-[11px] font-bold text-[#475569] dark:text-[#A9BBD4]">
                        Solicitar documento ou complemento na aba Pendências do Portal
                        <div className="mt-1 flex gap-2">
                          <input
                            value={complementPrompt}
                            onChange={(e) => setComplementPrompt(e.target.value)}
                            placeholder="Ex.: Favor anexar comprovante bancário ou XML da nota..."
                            className="flex-1 rounded-lg border border-[#D8E0EC] dark:border-[#243656] bg-[#F8FAFD] dark:bg-[#0A1424] px-2.5 py-1.5 text-xs"
                          />
                          <button
                            type="button"
                            onClick={() => {
                              if (!complementPrompt.trim()) {
                                onNotify('Descreva qual documento ou esclarecimento precisa do cliente.');
                                return;
                              }
                              handleTransitionStatus(activeIntake, 'pendente_informacao', {
                                solicitacaoComplemento: complementPrompt.trim(),
                                acao: 'Contador solicitou complemento na Área do Cliente',
                              });
                            }}
                            className="inline-flex items-center gap-1 rounded-lg border border-amber-300 bg-amber-50 dark:bg-amber-950/40 px-2.5 py-1.5 text-[11px] font-bold text-amber-900 dark:text-amber-200 hover:bg-amber-100 cursor-pointer whitespace-nowrap"
                          >
                            <MessageSquareWarning className="h-3.5 w-3.5" />
                            Pedir complemento
                          </button>
                        </div>
                      </label>
                    </div>

                    {/* Primary Workflow Action Buttons */}
                    <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-[#E5ECF5] dark:border-[#1E2E4A]">
                      <button
                        type="button"
                        onClick={() => handleSaveUnprocessedEdits(activeIntake)}
                        className="rounded-lg border border-[#D8E0EC] dark:border-[#243656] px-3 py-1.5 text-xs font-bold text-[#334155] dark:text-[#C5D2E6] hover:bg-[#F1F5F9] dark:hover:bg-[#152742] cursor-pointer"
                      >
                        Salvar edição
                      </button>
                      {activeIntake.status !== 'em_conferencia' && activeIntake.status !== 'aprovada' && (
                        <button
                          type="button"
                          onClick={() =>
                            handleTransitionStatus(activeIntake, 'em_conferencia', {
                              acao: 'Conferência técnica iniciada pelo contador',
                            })
                          }
                          className="rounded-lg border border-indigo-200 dark:border-indigo-800 bg-indigo-50 dark:bg-indigo-950/40 px-3 py-1.5 text-xs font-bold text-indigo-800 dark:text-indigo-200 cursor-pointer"
                        >
                          Iniciar conferência
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => handleApproveAndProcess(activeIntake)}
                        data-testid="btn-approve-and-process"
                        className="ml-auto inline-flex items-center gap-1.5 rounded-lg bg-[#0E7A4F] hover:bg-[#0B6340] text-white px-3.5 py-1.5 text-xs font-extrabold cursor-pointer"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        Aprovar e Processar no Diário
                      </button>
                    </div>
                  </div>
                )}

                {/* Immutable Audit Timeline */}
                <div className="pt-3 border-t border-[#E5ECF5] dark:border-[#1E2E4A] space-y-2">
                  <div className="flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-wider text-[#5B6B85] dark:text-[#8FA4C2]">
                    <History className="h-3.5 w-3.5" />
                    Rastreabilidade e Histórico ({activeIntake.historico.length})
                  </div>
                  <div className="space-y-1.5 max-h-44 overflow-y-auto pr-1">
                    {activeIntake.historico.map((h) => (
                      <div
                        key={h.id}
                        className="rounded-lg bg-[#F8FAFD] dark:bg-[#0A1424] border border-[#E5ECF5] dark:border-[#1E2E4A] px-2.5 py-1.5 text-[11px]"
                      >
                        <div className="flex items-center justify-between gap-2 font-bold text-[#0B1F40] dark:text-white">
                          <span>{h.acao}</span>
                          <span className="font-mono-num text-[10px] text-[#64748B]">
                            {new Date(h.dataHora).toLocaleString('pt-BR')}
                          </span>
                        </div>
                        <div className="text-[#5B6B85] dark:text-[#9BB0CC]">
                          {h.usuario} ({h.papel === 'cliente' ? 'Portal do Cliente' : 'Contador'}) →{' '}
                          <strong>{ACCOUNTING_WORKFLOW_META[h.paraStatus].label}</strong>
                        </div>
                        {h.observacao && (
                          <div className="text-[#475569] dark:text-[#B5C4DA] mt-0.5 italic">
                            “{h.observacao}”
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB B: Central de Pendências do Escritório (Multi-Company) */}
      {innerTab === 'pendencias' && (
        <div className="rounded-xl border border-[#DCE3EE] dark:border-[#1E2E4A] bg-white dark:bg-[#0D192D] overflow-hidden space-y-0">
          <div className="px-4 py-3 border-b border-[#E5ECF5] dark:border-[#1E2E4A] flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div>
              <h4 className="text-sm font-extrabold text-[#0B1F40] dark:text-white">
                Central de Pendências do Escritório — Competência {competencia}
              </h4>
              <p className="text-xs text-[#5B6B85] dark:text-[#9BB0CC]">
                Visão consolidada de todas as empresas. Clique em qualquer item para abrir direto a empresa e o registro.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Filter className="h-3.5 w-3.5 text-[#64748B]" />
              <select
                value={pendClientFilter}
                onChange={(e) => setPendClientFilter(e.target.value)}
                className="rounded-lg border border-[#D8E0EC] dark:border-[#243656] bg-[#F8FAFD] dark:bg-[#0A1424] px-2.5 py-1.5 text-xs font-semibold"
              >
                <option value="todas">Todas as empresas</option>
                {state.c
                  .filter((c) => c.st !== 'inativo')
                  .map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.nome}
                    </option>
                  ))}
              </select>
              <select
                value={pendRespFilter}
                onChange={(e) => setPendRespFilter(e.target.value)}
                className="rounded-lg border border-[#D8E0EC] dark:border-[#243656] bg-[#F8FAFD] dark:bg-[#0A1424] px-2.5 py-1.5 text-xs font-semibold"
              >
                <option value="todos">Todos responsáveis</option>
                {uniqueResponsibles.map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </select>
              <select
                value={pendTypeFilter}
                onChange={(e) => setPendTypeFilter(e.target.value)}
                className="rounded-lg border border-[#D8E0EC] dark:border-[#243656] bg-[#F8FAFD] dark:bg-[#0A1424] px-2.5 py-1.5 text-xs font-semibold"
              >
                <option value="todos">Todos os tipos</option>
                {(Object.keys(OFFICE_PENDENCY_TYPE_LABELS) as OfficePendencyType[]).map((k) => (
                  <option key={k} value={k}>
                    {OFFICE_PENDENCY_TYPE_LABELS[k]}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-[#E5ECF5] dark:border-[#1E2E4A] bg-[#F8FAFD] dark:bg-[#0A1424] text-[11px] font-bold uppercase tracking-wider text-[#5B6B85]">
                  <th className="py-2.5 px-3">Empresa</th>
                  <th className="py-2.5 px-3">Tipo de Pendência</th>
                  <th className="py-2.5 px-3">Detalhe</th>
                  <th className="py-2.5 px-3">Responsável</th>
                  <th className="py-2.5 px-3 text-right">Ação</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EDF2F7] dark:divide-[#1A2942]">
                {filteredPendencies.map((p) => (
                  <tr key={p.id} className="hover:bg-[#F9FBFE] dark:hover:bg-[#102038]/60">
                    <td className="py-2.5 px-3 font-bold text-[#0B1F40] dark:text-white">
                      {p.clientName}
                    </td>
                    <td className="py-2.5 px-3">
                      <span
                        className={`inline-flex rounded border px-2 py-0.5 text-[10px] font-bold ${
                          p.tipo === 'competencia_fechada'
                            ? 'bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800'
                            : p.prioridade === 'alta'
                              ? 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800'
                              : 'bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700'
                        }`}
                      >
                        {OFFICE_PENDENCY_TYPE_LABELS[p.tipo]}
                      </span>
                    </td>
                    <td className="py-2.5 px-3">
                      <div className="font-semibold text-[#1E293B] dark:text-[#E2EAF5]">{p.titulo}</div>
                      <div className="text-[11px] text-[#64748B]">{p.detalhe}</div>
                    </td>
                    <td className="py-2.5 px-3 text-[#475569] dark:text-[#B3C3DA] whitespace-nowrap">
                      <span className="inline-flex items-center gap-1">
                        <UserCheck className="h-3 w-3 text-[#D4A437]" />
                        {p.responsavel}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => {
                          onSelectClient(p.clientId);
                          if (p.intakeId) {
                            const found = (state.accountingIntakes || []).find((i) => i.id === p.intakeId);
                            setInnerTab('fila');
                            setStatusFilter('todos');
                            if (found) openIntakeReview(found);
                          } else if (p.targetModule === 'fiscal' && onNavigateExternalModule) {
                            onNavigateExternalModule('fiscal', p.clientId);
                          } else if (
                            p.targetModule === 'fechamento' ||
                            p.tipo === 'fechamento_pendente' ||
                            p.tipo === 'competencia_fechada'
                          ) {
                            onJumpAccountingTab('fechamento');
                          } else {
                            setInnerTab('estrutura');
                          }
                        }}
                        className="inline-flex items-center gap-1 rounded-md bg-[#0B1F40] text-white px-2.5 py-1 text-[11px] font-bold hover:bg-[#143263] cursor-pointer"
                      >
                        Abrir
                        <ArrowRight className="h-3 w-3" />
                      </button>
                    </td>
                  </tr>
                ))}
                {filteredPendencies.length === 0 && (
                  <tr>
                    <td colSpan={5} className="py-8 text-center text-xs text-[#64748B]">
                      Nenhuma pendência encontrada com os filtros selecionados.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB C: Estrutura Centralizada por Empresa (15 Áreas por Competência) */}
      {innerTab === 'estrutura' && (
        <div className="space-y-3">
          <div className="rounded-xl border border-[#DCE3EE] dark:border-[#1E2E4A] bg-white dark:bg-[#0D192D] px-4 py-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h4 className="text-sm font-extrabold text-[#0B1F40] dark:text-white">
                Ambiente Centralizado da Empresa — {selectedClient?.nome || 'Selecione uma empresa'}
              </h4>
              <p className="text-xs text-[#5B6B85] dark:text-[#9BB0CC]">
                Todas as 15 áreas da empresa vinculadas exclusivamente a este cadastro na competência {competencia}.
              </p>
            </div>
            <span className="font-mono-num text-xs font-bold text-[#0B1F40] dark:text-[#F0C85B]">
              Competência {competencia}
            </span>
          </div>

          {/* Individual Company Pendencies Panel */}
          {selectedClient && (
            <div
              className="rounded-xl border border-[#DCE3EE] dark:border-[#1E2E4A] bg-white dark:bg-[#0D192D] p-4 space-y-2.5"
              data-testid="company-individual-pendencies"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs font-extrabold uppercase tracking-wider text-[#0B1F40] dark:text-[#F0C85B]">
                  Painel Individual de Pendências — {selectedClient.nome} ({competencia})
                </div>
                <span className="font-mono-num text-xs font-bold text-[#475569] dark:text-[#A9BBD4]">
                  {selectedCompanyPendencies.length} pendência(s) em aberto
                </span>
              </div>

              {selectedCompanyPendencies.length === 0 ? (
                <div className="text-xs font-semibold text-emerald-700 dark:text-emerald-300">
                  Nenhuma pendência aberta para esta empresa na competência {competencia}.
                </div>
              ) : (
                <div className="divide-y divide-[#EDF2F7] dark:divide-[#1A2942] border-t border-[#EDF2F7] dark:border-[#1A2942]">
                  {selectedCompanyPendencies.slice(0, 6).map((p) => (
                    <div
                      key={p.id}
                      className="py-2 flex flex-wrap items-center justify-between gap-2 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="font-bold text-[#0B1F40] dark:text-white truncate">
                          {p.titulo}
                        </div>
                        <div className="text-[11px] text-[#5B6B85] dark:text-[#9BB0CC]">
                          {OFFICE_PENDENCY_TYPE_LABELS[p.tipo]} · {p.detalhe}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          if (p.intakeId) {
                            const found = (state.accountingIntakes || []).find((i) => i.id === p.intakeId);
                            setInnerTab('fila');
                            setStatusFilter('todos');
                            if (found) openIntakeReview(found);
                          } else if (p.targetModule === 'fiscal' && onNavigateExternalModule) {
                            onNavigateExternalModule('fiscal', p.clientId);
                          } else if (p.targetModule === 'fechamento' || p.tipo === 'fechamento_pendente') {
                            onJumpAccountingTab('fechamento');
                          } else {
                            setInnerTab('fila');
                          }
                        }}
                        className="inline-flex items-center gap-1 rounded-md border border-[#DCE3EE] dark:border-[#243656] px-2.5 py-1 text-[11px] font-bold text-[#0B1F40] dark:text-[#E2EAF5] hover:bg-[#F5F8FD] dark:hover:bg-[#142542] whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        Resolver
                        <ArrowRight className="h-3 w-3" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {companyAreas.map((area) => (
              <button
                key={area.key}
                type="button"
                onClick={() => handleAreaClick(area)}
                className="text-left rounded-xl border border-[#DCE3EE] dark:border-[#1E2E4A] bg-white dark:bg-[#0D192D] p-3.5 hover:border-[#D4A437] transition flex flex-col justify-between gap-2 cursor-pointer"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="font-mono-num text-[11px] font-extrabold text-[#D4A437] shrink-0">
                      {String(area.ordem).padStart(2, '0')}
                    </span>
                    <span className="text-xs font-extrabold text-[#0B1F40] dark:text-white truncate">
                      {area.titulo}
                    </span>
                  </div>
                  <span
                    className={`font-mono-num text-xs font-extrabold px-1.5 py-0.5 rounded ${
                      area.status === 'atencao'
                        ? 'bg-amber-50 text-amber-800 dark:bg-amber-950/40 dark:text-amber-300'
                        : area.status === 'ok'
                          ? 'bg-emerald-50 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300'
                          : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
                    }`}
                  >
                    {area.count}
                  </span>
                </div>
                <div className="text-[11px] text-[#5B6B85] dark:text-[#9BB0CC]">{area.resumo}</div>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Modal: Direct Accountant Entry (independent of client submission) */}
      <Modal
        open={directModalOpen}
        onClose={() => setDirectModalOpen(false)}
        title={`Registrar Informação Contábil Direta — ${selectedClient?.nome || ''}`}
      >
        <form onSubmit={handleCreateDirectAccountantIntake} className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs text-[#5B6B85] dark:text-[#9BB0CC]">
              Registre diretamente qualquer movimentação contábil da empresa para conferência técnica e lançamento no Livro Diário.
            </p>
            <VoiceFormButton
              context={{
                moduleId: 'accounting_intake_accountant',
                moduleTitle: 'Registro Direto pelo Contador',
                operationLabel: 'Lançar informação contábil da empresa',
                purpose: 'Registrar movimentação contábil diretamente pela equipe do escritório para conferência e contabilização.',
                todayIso: todayIso(),
                fields: [
                  {
                    key: 'categoria',
                    label: 'Categoria',
                    type: 'select',
                    options: ALL_CATEGORIES.map((c) => ({
                      value: c,
                      label: ACCOUNTING_INTAKE_CATEGORY_META[c].label,
                    })),
                  },
                  { key: 'titulo', label: 'Título / Histórico', type: 'text' },
                  { key: 'valor', label: 'Valor', type: 'currency' },
                  { key: 'dataEvento', label: 'Data', type: 'date' },
                  { key: 'contraparte', label: 'Contraparte', type: 'text' },
                  { key: 'documentoRef', label: 'Documento ref.', type: 'text' },
                  { key: 'descricao', label: 'Observações', type: 'textarea' },
                ],
                currentValues: {
                  categoria: dirCat,
                  titulo: dirTitle,
                  valor: dirValue,
                  dataEvento: dirDate,
                  contraparte: dirCounterparty,
                  documentoRef: dirDocRef,
                  descricao: dirDesc,
                },
              }}
              onApplyValues={(res) => {
                const vals = res.nextValues;
                if (vals.categoria && ALL_CATEGORIES.includes(vals.categoria as AccountingIntakeCategory)) {
                  setDirCat(vals.categoria as AccountingIntakeCategory);
                }
                if (vals.titulo) setDirTitle(String(vals.titulo));
                if (vals.valor !== undefined && vals.valor !== '') setDirValue(String(vals.valor));
                if (vals.dataEvento) setDirDate(String(vals.dataEvento).slice(0, 10));
                if (vals.contraparte) setDirCounterparty(String(vals.contraparte));
                if (vals.documentoRef) setDirDocRef(String(vals.documentoRef));
                if (vals.descricao) setDirDesc(String(vals.descricao));
              }}
              onNotify={onNotify}
              compact
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="block text-xs font-bold text-[#334155] dark:text-[#C5D2E6]">
              Categoria da operação
              <select
                value={dirCat}
                onChange={(e) => setDirCat(e.target.value as AccountingIntakeCategory)}
                data-testid="direct-intake-category"
                className="mt-1 w-full rounded-lg border border-[#D8E0EC] dark:border-[#243656] bg-[#F8FAFD] dark:bg-[#0A1424] px-3 py-2 text-xs"
              >
                {ALL_CATEGORIES.map((code) => (
                  <option key={code} value={code}>
                    {ACCOUNTING_INTAKE_CATEGORY_META[code].label}
                  </option>
                ))}
              </select>
            </label>
            <label className="block text-xs font-bold text-[#334155] dark:text-[#C5D2E6]">
              Data do fato gerador
              <input
                type="date"
                value={dirDate}
                onChange={(e) => setDirDate(e.target.value)}
                data-testid="direct-intake-date"
                className="mt-1 w-full rounded-lg border border-[#D8E0EC] dark:border-[#243656] bg-[#F8FAFD] dark:bg-[#0A1424] px-3 py-2 text-xs font-mono-num"
              />
            </label>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <label className="block sm:col-span-2 text-xs font-bold text-[#334155] dark:text-[#C5D2E6]">
              Histórico / Resumo *
              <input
                value={dirTitle}
                onChange={(e) => setDirTitle(e.target.value)}
                placeholder="Ex.: Provisão de energia elétrica abril"
                data-testid="direct-intake-title"
                className="mt-1 w-full rounded-lg border border-[#D8E0EC] dark:border-[#243656] bg-[#F8FAFD] dark:bg-[#0A1424] px-3 py-2 text-xs"
              />
            </label>
            <label className="block text-xs font-bold text-[#334155] dark:text-[#C5D2E6]">
              Valor (R$)
              <input
                type="number"
                step="0.01"
                value={dirValue}
                onChange={(e) => setDirValue(e.target.value)}
                data-testid="direct-intake-value"
                className="mt-1 w-full rounded-lg border border-[#D8E0EC] dark:border-[#243656] bg-[#F8FAFD] dark:bg-[#0A1424] px-3 py-2 text-xs font-mono-num"
              />
            </label>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="block text-xs font-bold text-[#334155] dark:text-[#C5D2E6]">
              Contraparte (Cliente / Fornecedor)
              <input
                value={dirCounterparty}
                onChange={(e) => setDirCounterparty(e.target.value)}
                className="mt-1 w-full rounded-lg border border-[#D8E0EC] dark:border-[#243656] bg-[#F8FAFD] dark:bg-[#0A1424] px-3 py-2 text-xs"
              />
            </label>
            <label className="block text-xs font-bold text-[#334155] dark:text-[#C5D2E6]">
              Documento de referência
              <input
                value={dirDocRef}
                onChange={(e) => setDirDocRef(e.target.value)}
                className="mt-1 w-full rounded-lg border border-[#D8E0EC] dark:border-[#243656] bg-[#F8FAFD] dark:bg-[#0A1424] px-3 py-2 text-xs"
              />
            </label>
          </div>

          <label className="block text-xs font-bold text-[#334155] dark:text-[#C5D2E6]">
            Observação técnica
            <textarea
              rows={2}
              value={dirDesc}
              onChange={(e) => setDirDesc(e.target.value)}
              className="mt-1 w-full rounded-lg border border-[#D8E0EC] dark:border-[#243656] bg-[#F8FAFD] dark:bg-[#0A1424] px-3 py-2 text-xs"
            />
          </label>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setDirectModalOpen(false)}
              className="rounded-lg border border-[#D8E0EC] dark:border-[#243656] px-3.5 py-1.5 text-xs font-bold cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              data-testid="direct-intake-submit"
              className="inline-flex items-center gap-1.5 rounded-lg apex-btn-navy px-4 py-1.5 text-xs font-extrabold cursor-pointer"
            >
              <Send className="h-3.5 w-3.5" />
              Registrar e abrir conferência
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
