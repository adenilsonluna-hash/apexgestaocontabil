import { ChangeEvent, FormEvent, Fragment, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  CheckCircle2,
  Copy,
  Download,
  Eye,
  FileCheck2,
  FileText,
  FolderTree,
  Landmark,
  Lock,
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  Scale,
  Search,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  AccountGroup,
  AccountingSubView,
  AccountNature,
  AppState,
  BalanceBookTerms,
  ChartAccount,
  ClientExplanatoryNotes,
  DocumentThemeId,
  JournalEntry,
  JournalEntryLine,
  JournalEntryOrigin,
  JournalLineType,
  OfxBankTransaction,
} from '../types/apex';
import { resolveDocumentAccountant } from '../utils/accountants';
import {
  ACCOUNT_GROUP_LABELS,
  buildAutomaticJournalEntriesForClient,
  buildDefaultBalanceBookTerms,
  calculateAccountingDre,
  calculateBalanceSheet,
  calculateOpeningBalanceSheet,
  calculateTrialBalance,
  DEFAULT_ACCOUNT_NATURE_BY_GROUP,
  getEffectiveChartAccounts,
  JOURNAL_ORIGIN_LABELS,
  validateJournalEntryLines,
} from '../utils/accounting';
import {
  buildDefaultExplanatoryNotes,
  calculateComparativeBalanceSheet,
  calculateComparativeDre,
  isAccountingDateLocked,
} from '../utils/accountingBooks';
import {
  formatBookNumber,
  getNextSequentialBookNumber,
  normalizeBookRegistry,
  parseBookNumber,
  registerIssuedBook,
  resolveBookTermsWithSequence,
  updateFirstBookAndResequence,
} from '../utils/accountingBookRegistry';
import {
  AccountingReportKind,
  generateAccountingReportPdf,
} from '../utils/accountingPdf';
import {
  buildClassicBalanceSheetRows,
  buildClassicDreRows,
} from '../utils/classicStatementFormat';
import { normalizeDocumentThemeId } from '../utils/documentThemes';
import { brl, formatDate, todayIso, uid } from '../utils/format';
import { buildSampleOfxContent, parseOfxContent } from '../utils/ofxParser';
import { TAX_REGIME_SHORT_LABELS } from '../utils/regimeObligations';
import { ClientDriveSyncHandler } from '../utils/googleDrive';
import { formatCsvContent } from '../utils/reports';
import { triggerDownload } from '../utils/storage';
import { buildPdfPreviewTarget } from '../utils/confirmDelete';
import { AccountingBooksWorkspace } from '../components/AccountingBooksWorkspace';
import { AdvancedStatementsWorkspace } from '../components/AdvancedStatementsWorkspace';
import { BalanceTermsEditor, OpeningBalanceWizard } from '../components/BalanceBookControls';
import { ClassicAccountingStatementSheet } from '../components/ClassicAccountingStatementSheet';
import { DocumentThemeSelect } from '../components/DocumentThemeSelector';
import { ExplanatoryNotesEditor } from '../components/ExplanatoryNotesEditor';
import { PreviewTarget } from '../components/FilePreviewModal';
import { ConfirmDeleteModal, Modal } from '../components/Modal';
import { KpiCard, StatusLabel } from '../components/StatusBadge';
import { UnifiedReportModal } from '../components/UnifiedReportModal';
import { VoiceFormButton } from '../components/VoiceFormButton';
import type { VoiceAppliedResult, VoiceFormContext } from '../types/voiceForm';
import {
  buildJournalEntryFromIntake,
  buildReversalJournalEntry,
  suggestAccountingClassification,
  transitionAccountingIntake,
} from '../utils/accountingGovernance';
import {
  ACCOUNTING_PRIMARY_TABS,
  AccountingClosingBooksSection,
  AccountingEntriesSection,
  AccountingPrimaryTab,
  resolveAccountingNavigation,
  suggestOfxCounterAccountCode,
  syncAccountingPeriodMonth,
} from '../utils/accountingNavigation';

interface AccountingViewProps {
  state: AppState;
  activeClientId: string;
  requestedSubTab?: AccountingSubView;
  onSelectClient: (clientId: string) => void;
  actorName?: string;
  canDelete: boolean;
  onUpdateState: (updater: (prev: AppState) => AppState, auditAction?: string) => void;
  onPreviewFile?: (target: PreviewTarget) => void;
  onNotify: (msg: string, isOk?: boolean) => void;
  onSyncFileToClientDrive?: ClientDriveSyncHandler;
  onNavigateExternalModule?: (
    module: 'fiscal' | 'pessoal' | 'area' | 'gestao',
    clientId?: string,
  ) => void;
}

interface DraftJournalLine {
  id: string;
  accountId: string;
  tipo: JournalLineType;
  valor: string;
}

interface StagedOfxRow extends OfxBankTransaction {
  selected: boolean;
  alreadyReconciled: boolean;
  counterAccountId: string;
}

const REPORT_TITLES: Record<AccountingReportKind, string> = {
  balancete: 'Balancete de Verificação',
  balanco_abertura: 'Balanço de Abertura',
  dre: 'DRE Contábil',
  balanco: 'Balanço Patrimonial',
};

export function AccountingView({
  state,
  activeClientId,
  requestedSubTab,
  onSelectClient,
  actorName,
  canDelete,
  onUpdateState,
  onPreviewFile,
  onNotify,
}: AccountingViewProps) {
  const today = todayIso();
  const effectiveActorName = actorName || state.config.prest.contador || 'Contador Responsável';
  const initialNav = resolveAccountingNavigation(requestedSubTab);
  const [primaryTab, setPrimaryTab] = useState<AccountingPrimaryTab>(initialNav.primaryTab);
  const [unifiedReportOpen, setUnifiedReportOpen] = useState(false);
  const [entriesSection, setEntriesSection] = useState<AccountingEntriesSection>(
    initialNav.entriesSection,
  );
  const [closingBooksSection, setClosingBooksSection] =
    useState<AccountingClosingBooksSection>(initialNav.closingBooksSection);
  const [chartModalOpen, setChartModalOpen] = useState<boolean>(Boolean(initialNav.openChartModal));
  const [autoSyncEnabled, setAutoSyncEnabled] = useState<boolean>(true);
  const lastAutoSyncSignatureRef = useRef<string>('');
  const [activeCompetencia, setActiveCompetencia] = useState<string>(today.slice(0, 7));
  const [reversalTarget, setReversalTarget] = useState<JournalEntry | null>(null);
  const [reversalReason, setReversalReason] = useState('');
  const [entrySearch, setEntrySearch] = useState('');
  const [entryOriginFilter, setEntryOriginFilter] = useState<string>('todas');
  const [localClientId, setLocalClientId] = useState<string>(
    activeClientId || state.c[0]?.id || '',
  );

  useEffect(() => {
    if (requestedSubTab) {
      const resolved = resolveAccountingNavigation(requestedSubTab);
      setPrimaryTab(resolved.primaryTab);
      setEntriesSection(resolved.entriesSection);
      setClosingBooksSection(resolved.closingBooksSection);
      if (resolved.openChartModal) {
        setChartModalOpen(true);
      }
    }
  }, [requestedSubTab]);

  useEffect(() => {
    if (activeClientId) {
      setLocalClientId(activeClientId);
    } else if (!localClientId && state.c[0]?.id) {
      setLocalClientId(state.c[0].id);
    }
  }, [activeClientId, localClientId, state.c]);

  const currentClient =
    state.c.find((c) => c.id === localClientId) || state.c[0] || null;
  const effectiveClientId = currentClient?.id || '';

  const handleChangeClient = (id: string) => {
    setLocalClientId(id);
    onSelectClient(id);
  };

  // Single unified Competence / Period filter (YYYY-MM or '' for full accumulated period)
  const [periodMonth, setPeriodMonth] = useState<string>('');
  const handleChangePeriodMonth = (nextMonth: string) => {
    const synced = syncAccountingPeriodMonth(nextMonth, activeCompetencia, today.slice(0, 7));
    setPeriodMonth(synced.periodMonth);
    setActiveCompetencia(synced.activeCompetencia);
  };
  const periodStart = periodMonth ? `${periodMonth}-01` : undefined;
  const periodEnd = periodMonth ? `${periodMonth}-31` : undefined;
  const periodLabel = periodMonth ? periodMonth : 'Acumulado Geral';

  const openClientIntakes = useMemo(
    () =>
      (state.accountingIntakes || []).filter(
        (i) =>
          i.cli === effectiveClientId &&
          i.status !== 'processada' &&
          i.status !== 'corrigida_estornada',
      ),
    [state.accountingIntakes, effectiveClientId],
  );

  // Effective chart of accounts
  const chartAccounts = useMemo(
    () => getEffectiveChartAccounts(state.chartAccounts, effectiveClientId),
    [state.chartAccounts, effectiveClientId],
  );
  const analyticAccounts = useMemo(
    () => chartAccounts.filter((a) => a.analitica),
    [chartAccounts],
  );
  const bankAccounts = useMemo(
    () =>
      analyticAccounts.filter(
        (a) => a.codigo.startsWith('1.1.01') || a.nome.toLowerCase().includes('banco'),
      ),
    [analyticAccounts],
  );

  const clientJournalEntries = useMemo(
    () =>
      (state.journalEntries || [])
        .filter((e) => e.cli === effectiveClientId)
        .filter((e) => (!periodMonth ? true : e.data.startsWith(periodMonth)))
        .sort((a, b) => b.data.localeCompare(a.data) || (b.numero || '').localeCompare(a.numero || '')),
    [state.journalEntries, effectiveClientId, periodMonth],
  );

  const trialBalance = useMemo(
    () =>
      effectiveClientId
        ? calculateTrialBalance(state.chartAccounts, state.journalEntries || [], effectiveClientId, {
            startDate: periodStart,
            endDate: periodEnd,
            includeZeroRows: false,
          })
        : null,
    [state.chartAccounts, state.journalEntries, effectiveClientId, periodStart, periodEnd],
  );

  const accountingDre = useMemo(
    () =>
      effectiveClientId
        ? calculateAccountingDre(state.chartAccounts, state.journalEntries || [], effectiveClientId, {
            startDate: periodStart,
            endDate: periodEnd,
          })
        : null,
    [state.chartAccounts, state.journalEntries, effectiveClientId, periodStart, periodEnd],
  );

  const balanceSheet = useMemo(
    () =>
      effectiveClientId
        ? calculateBalanceSheet(
            state.chartAccounts,
            state.journalEntries || [],
            effectiveClientId,
            periodEnd,
          )
        : null,
    [state.chartAccounts, state.journalEntries, effectiveClientId, periodEnd],
  );

  const openingBalanceSheet = useMemo(
    () =>
      effectiveClientId
        ? calculateOpeningBalanceSheet(
            state.chartAccounts,
            state.journalEntries || [],
            effectiveClientId,
            periodEnd,
          )
        : null,
    [state.chartAccounts, state.journalEntries, effectiveClientId, periodEnd],
  );

  const existingOpeningEntry = useMemo(
    () =>
      (state.journalEntries || []).find(
        (e) => e.cli === effectiveClientId && e.origem === 'abertura',
      ),
    [state.journalEntries, effectiveClientId],
  );

  const pendingAutoSync = useMemo(
    () =>
      effectiveClientId
        ? buildAutomaticJournalEntriesForClient(state, effectiveClientId, {
            referenceMonth: periodMonth || today.slice(0, 7),
          })
        : {
            entries: [],
            summary: { bookkeeping: 0, fiscal: 0, finance: 0, payroll: 0, total: 0 },
          },
    [state, effectiveClientId, periodMonth, today],
  );

  const activeLockDate = state.accountingLockDateByClient?.[effectiveClientId] || '';

  const handleSyncAutomaticPostings = (silent = false): number => {
    if (!effectiveClientId || !currentClient) return 0;
    if (pendingAutoSync.entries.length === 0) {
      if (!silent) {
        onNotify('Todos os lançamentos de Fiscal, Financeiro e Folha já estão sincronizados.', true);
      }
      return 0;
    }
    const allowedEntries = pendingAutoSync.entries.filter(
      (e) => !isAccountingDateLocked(activeLockDate, e.data),
    );
    const blockedCount = pendingAutoSync.entries.length - allowedEntries.length;
    if (allowedEntries.length === 0) {
      if (!silent) {
        onNotify(
          `Sincronização bloqueada: todos os ${blockedCount} lançamento(s) pendente(s) possuem data igual ou anterior à trava contábil (${formatDate(activeLockDate)}).`,
        );
      }
      return 0;
    }
    const { summary } = pendingAutoSync;
    onUpdateState(
      (prev) => ({
        ...prev,
        journalEntries: [...allowedEntries, ...(prev.journalEntries || [])],
      }),
      `Sincronizou ${allowedEntries.length} lançamento(s) contábil(is) automático(s) para ${currentClient.nome}`,
    );
    if (!silent) {
      const breakdown = [
        summary.bookkeeping ? `${summary.bookkeeping} escrituração` : '',
        summary.fiscal ? `${summary.fiscal} fiscal` : '',
        summary.finance ? `${summary.finance} financeiro` : '',
        summary.payroll ? `${summary.payroll} folha DP` : '',
      ]
        .filter(Boolean)
        .join(', ');
      onNotify(
        `${allowedEntries.length} lançamento(s) automático(s) integrado(s) (${breakdown}).${blockedCount > 0 ? ` ${blockedCount} ignorado(s) pela trava até ${formatDate(activeLockDate)}.` : ' Demonstrações atualizadas automaticamente!'}`,
        true,
      );
    }
    return allowedEntries.length;
  };

  // Automatic real-time posting engine: posts unlocked pending Fiscal/Finance/Payroll entries without manual clicks
  useEffect(() => {
    if (!autoSyncEnabled || !effectiveClientId || !currentClient) return;
    if (pendingAutoSync.entries.length === 0) return;

    const allowedEntries = pendingAutoSync.entries.filter(
      (e) => !isAccountingDateLocked(activeLockDate, e.data),
    );
    if (allowedEntries.length === 0) return;

    const sig = `${effectiveClientId}|${periodMonth}|${allowedEntries.length}|${allowedEntries.map((e) => e.autoSourceKey || e.id).join(',')}`;
    if (lastAutoSyncSignatureRef.current === sig) return;
    lastAutoSyncSignatureRef.current = sig;

    onUpdateState(
      (prev) => {
        const existingKeys = new Set(
          (prev.journalEntries || [])
            .filter((j) => j.cli === effectiveClientId && j.autoSourceKey)
            .map((j) => j.autoSourceKey),
        );
        const fresh = allowedEntries.filter(
          (e) => !e.autoSourceKey || !existingKeys.has(e.autoSourceKey),
        );
        if (fresh.length === 0) return prev;
        return {
          ...prev,
          journalEntries: [...fresh, ...(prev.journalEntries || [])],
        };
      },
      `Contabilizou automaticamente ${allowedEntries.length} lançamento(s) integrados para ${currentClient.nome}`,
    );
  }, [
    autoSyncEnabled,
    effectiveClientId,
    currentClient,
    periodMonth,
    activeLockDate,
    pendingAutoSync.entries,
    onUpdateState,
  ]);

  // One-click automatic accounting for any client-portal submissions (replaces manual Central queue)
  const handleAutoProcessClientIntakes = () => {
    if (!effectiveClientId || !currentClient || openClientIntakes.length === 0) return;
    const baseSeq = (state.journalEntries || []).filter((j) => j.cli === effectiveClientId).length;
    const created: JournalEntry[] = [];
    const updatedMap = new Map<string, (typeof openClientIntakes)[number]>();

    openClientIntakes.forEach((intake) => {
      if (isAccountingDateLocked(activeLockDate, intake.dataEvento || today)) return;
      const suggestion = suggestAccountingClassification(intake.categoria, chartAccounts);
      const debitId = intake.debitAccountId || suggestion.debitAccountId;
      const creditId = intake.creditAccountId || suggestion.creditAccountId;
      if (!debitId || !creditId || Number(intake.valor || 0) <= 0) return;

      const approvedIntake =
        intake.status === 'aprovada'
          ? intake
          : (() => {
              const ap = transitionAccountingIntake(intake, {
                toStatus: 'aprovada',
                usuario: effectiveActorName,
                papel: 'contador',
                acao: 'Aprovado automaticamente para contabilização',
                debitAccountId: debitId,
                creditAccountId: creditId,
              });
              return ap.ok ? ap.record : { ...intake, status: 'aprovada' as const };
            })();

      const built = buildJournalEntryFromIntake(approvedIntake, {
        chartAccounts,
        debitAccountId: debitId,
        creditAccountId: creditId,
        numero: String(baseSeq + created.length + 1).padStart(4, '0'),
        processadoPor: effectiveActorName,
        aprovadoPor: effectiveActorName,
      });
      if (!built.ok) return;
      created.push(built.entry);
      const tr = transitionAccountingIntake(approvedIntake, {
        toStatus: 'processada',
        usuario: effectiveActorName,
        papel: 'contador',
        acao: `Contabilizado automaticamente (Lançamento nº ${built.entry.numero})`,
        journalEntryId: built.entry.id,
        debitAccountId: debitId,
        creditAccountId: creditId,
      });
      if (tr.ok) {
        updatedMap.set(intake.id, tr.record);
      }
    });

    if (created.length === 0) {
      onNotify('Nenhum envio pendente com valor válido disponível para contabilização automática.');
      return;
    }

    onUpdateState(
      (prev) => ({
        ...prev,
        journalEntries: [...created, ...(prev.journalEntries || [])],
        accountingIntakes: (prev.accountingIntakes || []).map((i) => updatedMap.get(i.id) || i),
      }),
      `Contabilizou automaticamente ${created.length} envio(s) do cliente (${currentClient.nome})`,
    );
    onNotify(`${created.length} envio(s) do cliente contabilizado(s) automaticamente.`, true);
  };

  // ===========================================================================
  // Sub-tab 1: Double-Entry Journal Modal (Create + Edit + Auto-balance)
  // ===========================================================================
  const [jeModalOpen, setJeModalOpen] = useState(false);
  const [editingEntryId, setEditingEntryId] = useState<string | null>(null);
  const [jeNumero, setJeNumero] = useState('');
  const [jeData, setJeData] = useState(today);
  const [jeHist, setJeHist] = useState('');
  const [jeDocRef, setJeDocRef] = useState('');
  const [jeOrigem, setJeOrigem] = useState<JournalEntryOrigin>('manual');
  const [jeLines, setJeLines] = useState<DraftJournalLine[]>([]);
  const [deleteEntryTarget, setDeleteEntryTarget] = useState<JournalEntry | null>(null);

  const jeVoiceContext = useMemo<VoiceFormContext>(() => {
    const accountOptions = analyticAccounts.map((a) => ({
      value: a.id,
      label: `${a.codigo} - ${a.nome}`,
    }));
    const currentDebit = jeLines.find((l) => l.tipo === 'D');
    const currentCredit = jeLines.find((l) => l.tipo === 'C');
    return {
      moduleId: 'contabil_lancamento',
      moduleTitle: 'Contábil — Lançamento Contábil',
      operationLabel: editingEntryId
        ? `Edição do lançamento nº ${jeNumero}`
        : `Novo lançamento contábil (${currentClient?.nome || 'Empresa'})`,
      purpose: 'Montar um lançamento contábil por partidas dobradas com data, conta de débito, conta de crédito, valor e histórico.',
      todayIso: today,
      fields: [
        { key: 'data', label: 'Data do lançamento', type: 'date', required: true },
        {
          key: 'origem',
          label: 'Origem / Tipo do lançamento',
          type: 'select',
          options: Object.entries(JOURNAL_ORIGIN_LABELS).map(([value, label]) => ({
            value,
            label,
          })),
        },
        {
          key: 'contaDebito',
          label: 'Conta de Débito (Plano de Contas)',
          type: 'select',
          required: true,
          options: accountOptions,
        },
        {
          key: 'contaCredito',
          label: 'Conta de Crédito (Plano de Contas)',
          type: 'select',
          required: true,
          options: accountOptions,
        },
        { key: 'valor', label: 'Valor da partida dobrada (R$)', type: 'currency', required: true },
        { key: 'historico', label: 'Histórico contábil', type: 'textarea', required: true },
        { key: 'docRef', label: 'Documento / Comprovante de referência', type: 'text' },
      ],
      currentValues: {
        data: jeData,
        origem: jeOrigem,
        contaDebito: currentDebit?.accountId || '',
        contaCredito: currentCredit?.accountId || '',
        valor: currentDebit?.valor || currentCredit?.valor || '',
        historico: jeHist,
        docRef: jeDocRef,
      },
      rules: [
        'Selecione contaDebito e contaCredito estritamente entre as contas analíticas existentes nas opções do plano de contas.',
      ],
    };
  }, [
    analyticAccounts,
    jeLines,
    editingEntryId,
    jeNumero,
    currentClient?.nome,
    today,
    jeData,
    jeOrigem,
    jeHist,
    jeDocRef,
  ]);

  const handleApplyJeVoice = (result: VoiceAppliedResult) => {
    const v = result.nextValues;
    const applied = new Set(result.appliedKeys);

    if (applied.has('data') && v.data) setJeData(String(v.data));
    if (applied.has('origem') && typeof v.origem === 'string' && v.origem in JOURNAL_ORIGIN_LABELS) {
      setJeOrigem(v.origem as JournalEntryOrigin);
    }
    if (applied.has('historico')) setJeHist(String(v.historico || ''));
    if (applied.has('docRef')) setJeDocRef(String(v.docRef || ''));

    if (applied.has('contaDebito') || applied.has('contaCredito') || applied.has('valor')) {
      setJeLines((prev) => {
        const debitExisting = prev.find((l) => l.tipo === 'D');
        const creditExisting = prev.find((l) => l.tipo === 'C');
        const defaultAcc = analyticAccounts[0]?.id || '';
        const nextVal = applied.has('valor')
          ? String(v.valor ?? '')
          : debitExisting?.valor || creditExisting?.valor || '';
        const debitLine: DraftJournalLine = {
          id: debitExisting?.id || uid(),
          tipo: 'D',
          accountId:
            applied.has('contaDebito') && v.contaDebito
              ? String(v.contaDebito)
              : debitExisting?.accountId || defaultAcc,
          valor: nextVal,
        };
        const creditLine: DraftJournalLine = {
          id: creditExisting?.id || uid(),
          tipo: 'C',
          accountId:
            applied.has('contaCredito') && v.contaCredito
              ? String(v.contaCredito)
              : creditExisting?.accountId || defaultAcc,
          valor: nextVal,
        };
        return [debitLine, creditLine];
      });
    }
  };

  const openNewJournalModal = (template?: 'receita' | 'despesa' | 'capital' | 'abertura') => {
    const bankAcc = analyticAccounts.find((a) => a.codigo === '1.1.01.02') || analyticAccounts[0];
    const recAcc = analyticAccounts.find((a) => a.codigo === '3.1.01.01') || analyticAccounts[0];
    const expAcc = analyticAccounts.find((a) => a.codigo === '5.2.01.04') || analyticAccounts[0];
    const capAcc = analyticAccounts.find((a) => a.codigo === '2.3.01.01') || analyticAccounts[0];

    setEditingEntryId(null);
    const nextSeq =
      (state.journalEntries || []).filter((j) => j.cli === effectiveClientId).length + 1;
    setJeNumero(String(nextSeq).padStart(4, '0'));
    setJeData(template === 'abertura' ? `${today.slice(0, 4)}-01-01` : today);
    setJeOrigem(template === 'abertura' ? 'abertura' : 'manual');

    if (template === 'receita') {
      setJeHist('Recebimento de receita de prestação de serviços');
      setJeDocRef('');
      setJeLines([
        { id: uid(), accountId: bankAcc?.id || '', tipo: 'D', valor: '1500.00' },
        { id: uid(), accountId: recAcc?.id || '', tipo: 'C', valor: '1500.00' },
      ]);
    } else if (template === 'despesa') {
      setJeHist('Pagamento de despesa operacional');
      setJeDocRef('');
      setJeLines([
        { id: uid(), accountId: expAcc?.id || '', tipo: 'D', valor: '500.00' },
        { id: uid(), accountId: bankAcc?.id || '', tipo: 'C', valor: '500.00' },
      ]);
    } else if (template === 'capital' || template === 'abertura') {
      setJeHist(
        template === 'abertura'
          ? 'Balanço de Abertura — Saldos iniciais em conta corrente e Capital Social'
          : 'Aporte / integralização de capital social em banco',
      );
      setJeDocRef(template === 'abertura' ? 'BAL-ABERTURA' : 'ALT-CONT');
      setJeLines([
        { id: uid(), accountId: bankAcc?.id || '', tipo: 'D', valor: '10000.00' },
        { id: uid(), accountId: capAcc?.id || '', tipo: 'C', valor: '10000.00' },
      ]);
    } else {
      setJeHist('');
      setJeDocRef('');
      setJeLines([
        { id: uid(), accountId: bankAcc?.id || '', tipo: 'D', valor: '' },
        { id: uid(), accountId: recAcc?.id || '', tipo: 'C', valor: '' },
      ]);
    }
    setJeModalOpen(true);
  };

  const openEditJournalModal = (entry: JournalEntry) => {
    setEditingEntryId(entry.id);
    setJeNumero(entry.numero || '');
    setJeData(entry.data || today);
    setJeHist(entry.historico || '');
    setJeDocRef(entry.documentoRef || '');
    setJeOrigem(entry.origem || 'manual');
    setJeLines(
      entry.lines.map((line) => {
        const matched =
          analyticAccounts.find((a) => a.id === line.accountId) ||
          analyticAccounts.find((a) => a.codigo === line.accountCode);
        return {
          id: line.id || uid(),
          accountId: matched?.id || line.accountId,
          tipo: line.tipo,
          valor: line.valor.toFixed(2),
        };
      }),
    );
    setJeModalOpen(true);
  };

  const openDuplicateJournalModal = (entry: JournalEntry) => {
    setEditingEntryId(null);
    const nextSeq =
      (state.journalEntries || []).filter((j) => j.cli === effectiveClientId).length + 1;
    setJeNumero(String(nextSeq).padStart(4, '0'));
    setJeData(today);
    setJeHist(entry.historico || '');
    setJeDocRef('');
    setJeOrigem('manual');
    setJeLines(
      entry.lines.map((line) => {
        const matched =
          analyticAccounts.find((a) => a.id === line.accountId) ||
          analyticAccounts.find((a) => a.codigo === line.accountCode);
        return {
          id: uid(),
          accountId: matched?.id || line.accountId,
          tipo: line.tipo,
          valor: line.valor.toFixed(2),
        };
      }),
    );
    setJeModalOpen(true);
  };

  const draftValidation = useMemo(
    () =>
      validateJournalEntryLines(
        jeLines.map((l) => ({
          accountId: l.accountId,
          tipo: l.tipo,
          valor: Number(String(l.valor).replace(',', '.')) || 0,
        })),
      ),
    [jeLines],
  );

  const handleAutoBalanceDraft = () => {
    if (jeLines.length < 2) return;
    const deb = draftValidation.totalDebitos;
    const cred = draftValidation.totalCreditos;
    const diff = Math.round((deb - cred) * 100) / 100;
    if (Math.abs(diff) < 0.005) return;

    setJeLines((prev) => {
      const next = [...prev];
      const targetSide: JournalLineType = diff > 0 ? 'C' : 'D';
      const absDiff = Math.abs(diff);
      // Update last line of the weaker side, or append a balancing line
      let idx = -1;
      for (let i = next.length - 1; i >= 0; i--) {
        if (next[i].tipo === targetSide) {
          idx = i;
          break;
        }
      }
      if (idx >= 0) {
        const currentVal = Number(String(next[idx].valor).replace(',', '.')) || 0;
        next[idx] = { ...next[idx], valor: (currentVal + absDiff).toFixed(2) };
      } else {
        const fallbackAcc =
          analyticAccounts.find((a) => a.codigo === '1.1.01.02') || analyticAccounts[0];
        next.push({
          id: uid(),
          accountId: fallbackAcc?.id || '',
          tipo: targetSide,
          valor: absDiff.toFixed(2),
        });
      }
      return next;
    });
  };

  const handleSaveJournalEntry = (e: FormEvent) => {
    e.preventDefault();
    if (!effectiveClientId) return;
    if (isAccountingDateLocked(activeLockDate, jeData)) {
      onNotify(
        `Período travado até ${formatDate(activeLockDate)}. Desbloqueie em "Livros & Encerramento" para alterar ou lançar nesta data.`,
      );
      return;
    }
    if (editingEntryId) {
      const original = (state.journalEntries || []).find((x) => x.id === editingEntryId);
      if (original && isAccountingDateLocked(activeLockDate, original.data)) {
        onNotify(
          `Este lançamento pertence ao período travado até ${formatDate(activeLockDate)}. Desbloqueie em "Livros & Encerramento" antes de editar.`,
        );
        return;
      }
    }
    if (!jeHist.trim()) {
      onNotify('Informe o histórico do lançamento contábil.');
      return;
    }
    if (!draftValidation.valid) {
      onNotify(draftValidation.errors[0] || 'Partida dobrada desequilibrada.');
      return;
    }

    const lines: JournalEntryLine[] = jeLines.map((dl) => {
      const acc = analyticAccounts.find((a) => a.id === dl.accountId);
      return {
        id: dl.id || uid(),
        accountId: dl.accountId,
        accountCode: acc?.codigo || '',
        accountName: acc?.nome || 'Conta Contábil',
        tipo: dl.tipo,
        valor: Math.round((Number(String(dl.valor).replace(',', '.')) || 0) * 100) / 100,
      };
    });

    if (editingEntryId) {
      const numLabel = jeNumero.trim() || '0001';
      onUpdateState(
        (prev) => ({
          ...prev,
          journalEntries: (prev.journalEntries || []).map((existing) =>
            existing.id === editingEntryId
              ? {
                  ...existing,
                  numero: numLabel,
                  data: jeData,
                  historico: jeHist.trim(),
                  documentoRef: jeDocRef.trim() || undefined,
                  origem: jeOrigem,
                  lines,
                }
              : existing,
          ),
        }),
        `Editou lançamento contábil nº ${numLabel} (${currentClient?.nome})`,
      );
      setJeModalOpen(false);
      setEditingEntryId(null);
      onNotify(`Lançamento nº ${numLabel} atualizado com sucesso.`, true);
      return;
    }

    const nextSeq =
      (state.journalEntries || []).filter((j) => j.cli === effectiveClientId).length + 1;

    const entry: JournalEntry = {
      id: uid(),
      cli: effectiveClientId,
      data: jeData,
      numero: jeNumero.trim() || String(nextSeq).padStart(4, '0'),
      historico: jeHist.trim(),
      documentoRef: jeDocRef.trim() || undefined,
      origem: jeOrigem,
      lines,
      criadoEm: today,
    };

    onUpdateState(
      (prev) => ({
        ...prev,
        journalEntries: [entry, ...(prev.journalEntries || [])],
      }),
      `Lançou partida dobrada nº ${entry.numero} (${currentClient?.nome})`,
    );
    setJeModalOpen(false);
    onNotify(`Lançamento nº ${entry.numero} registrado com partidas equilibradas.`, true);
  };

  // ===========================================================================
  // Sub-tab 2: .OFX Bank Conciliation
  // ===========================================================================
  const ofxFileRef = useRef<HTMLInputElement>(null);
  const [ofxMeta, setOfxMeta] = useState<{
    bankId?: string;
    accountId?: string;
    ledgerBalance?: number;
  } | null>(null);
  const [ofxRows, setOfxRows] = useState<StagedOfxRow[]>([]);
  const [ofxBankAccountId, setOfxBankAccountId] = useState<string>(
    bankAccounts.find((a) => a.codigo === '1.1.01.02')?.id ||
      bankAccounts[0]?.id ||
      'acc-1.1.01.02',
  );

  const suggestCounterAccount = (tx: OfxBankTransaction): string => {
    const suggestedCode = suggestOfxCounterAccountCode(tx);
    const exact = analyticAccounts.find((a) => a.codigo === suggestedCode);
    if (exact) return exact.id;
    if (tx.valor > 0) {
      return (
        analyticAccounts.find((a) => a.grupo === 'receita')?.id ||
        analyticAccounts[0]?.id ||
        ''
      );
    }
    return (
      analyticAccounts.find((a) => a.grupo === 'despesa')?.id ||
      analyticAccounts[0]?.id ||
      ''
    );
  };

  const loadParsedOfxText = (rawText: string) => {
    const parsed = parseOfxContent(rawText);
    if (parsed.transactions.length === 0) {
      onNotify('Nenhuma movimentação encontrada no arquivo .OFX.');
      return;
    }
    const existingFitIds = new Set(state.importedOfxFitIds || []);
    setOfxMeta({
      bankId: parsed.bankId,
      accountId: parsed.accountId,
      ledgerBalance: parsed.ledgerBalance,
    });
    setOfxRows(
      parsed.transactions.map((tx) => {
        const reconciledKey = `${effectiveClientId}:${tx.fitid}`;
        const alreadyReconciled = existingFitIds.has(reconciledKey) || existingFitIds.has(tx.fitid);
        return {
          ...tx,
          selected: !alreadyReconciled,
          alreadyReconciled,
          counterAccountId: suggestCounterAccount(tx),
        };
      }),
    );
    onNotify(`${parsed.transactions.length} transação(ões) carregada(s) do extrato .OFX.`, true);
  };

  const handleOfxUpload = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => loadParsedOfxText(String(reader.result || ''));
    reader.readAsText(file);
    e.target.value = '';
  };

  const handleReconcileOfx = () => {
    if (!effectiveClientId) return;
    const toImport = ofxRows.filter((r) => r.selected && !r.alreadyReconciled && r.counterAccountId);
    if (toImport.length === 0) {
      onNotify('Selecione ao menos uma transação pendente para conciliar.');
      return;
    }
    const lockedRow = toImport.find((r) => isAccountingDateLocked(activeLockDate, r.data));
    if (lockedRow) {
      onNotify(
        `A transação de ${formatDate(lockedRow.data)} está em período travado até ${formatDate(activeLockDate)}. Desbloqueie o período em "Livros & Encerramento".`,
      );
      return;
    }

    const bankAcc =
      analyticAccounts.find((a) => a.id === ofxBankAccountId) || bankAccounts[0] || analyticAccounts[0];
    if (!bankAcc) {
      onNotify('Selecione a conta bancária analítica de destino.');
      return;
    }

    const baseSeq = (state.journalEntries || []).filter((j) => j.cli === effectiveClientId).length;
    const createdEntries: JournalEntry[] = toImport.map((row, idx) => {
      const counterAcc = analyticAccounts.find((a) => a.id === row.counterAccountId) || analyticAccounts[0];
      const absVal = Math.abs(row.valor);
      const isCredit = row.valor > 0; // bank inflow => D Bank / C Counter

      const lines: JournalEntryLine[] = isCredit
        ? [
            {
              id: uid(),
              accountId: bankAcc.id,
              accountCode: bankAcc.codigo,
              accountName: bankAcc.nome,
              tipo: 'D',
              valor: absVal,
            },
            {
              id: uid(),
              accountId: counterAcc.id,
              accountCode: counterAcc.codigo,
              accountName: counterAcc.nome,
              tipo: 'C',
              valor: absVal,
            },
          ]
        : [
            {
              id: uid(),
              accountId: counterAcc.id,
              accountCode: counterAcc.codigo,
              accountName: counterAcc.nome,
              tipo: 'D',
              valor: absVal,
            },
            {
              id: uid(),
              accountId: bankAcc.id,
              accountCode: bankAcc.codigo,
              accountName: bankAcc.nome,
              tipo: 'C',
              valor: absVal,
            },
          ];

      return {
        id: uid(),
        cli: effectiveClientId,
        data: row.data,
        numero: String(baseSeq + idx + 1).padStart(4, '0'),
        historico: `OFX: ${row.nome}${row.memo && row.memo !== row.nome ? ` — ${row.memo}` : ''}`,
        documentoRef: row.fitid,
        origem: 'ofx',
        ofxFitId: row.fitid,
        lines,
        criadoEm: today,
      };
    });

    const newFitKeys = toImport.map((r) => `${effectiveClientId}:${r.fitid}`);
    onUpdateState(
      (prev) => ({
        ...prev,
        journalEntries: [...createdEntries, ...(prev.journalEntries || [])],
        importedOfxFitIds: Array.from(new Set([...(prev.importedOfxFitIds || []), ...newFitKeys])),
      }),
      `Conciliou ${createdEntries.length} lançamento(s) via extrato .OFX (${currentClient?.nome})`,
    );

    setOfxRows((prev) =>
      prev.map((row) =>
        toImport.some((imp) => imp.fitid === row.fitid)
          ? { ...row, selected: false, alreadyReconciled: true }
          : row,
      ),
    );
    onNotify(`${createdEntries.length} lançamento(s) contábil(is) conciliado(s) com partidas dobradas.`, true);
  };

  // ===========================================================================
  // Sub-tab 3: Chart of Accounts (Create + Edit + Delete)
  // ===========================================================================
  const [accGroupFilter, setAccGroupFilter] = useState<'' | AccountGroup>('');
  const [accSearch, setAccSearch] = useState('');
  const [accModalOpen, setAccModalOpen] = useState(false);
  const [editingAccount, setEditingAccount] = useState<ChartAccount | null>(null);
  const [accCode, setAccCode] = useState('');
  const [accName, setAccName] = useState('');
  const [accGroup, setAccGroup] = useState<AccountGroup>('despesa');
  const [accNature, setAccNature] = useState<AccountNature>('devedora');
  const [accAnalytic, setAccAnalytic] = useState(true);
  const [deleteAccountTarget, setDeleteAccountTarget] = useState<ChartAccount | null>(null);

  const filteredChart = useMemo(() => {
    const q = accSearch.trim().toLowerCase();
    return chartAccounts.filter((acc) => {
      if (accGroupFilter && acc.grupo !== accGroupFilter) return false;
      if (q && !`${acc.codigo} ${acc.nome}`.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [chartAccounts, accGroupFilter, accSearch]);

  const openNewChartAccountModal = () => {
    setEditingAccount(null);
    setAccCode('');
    setAccName('');
    setAccGroup('despesa');
    setAccNature('devedora');
    setAccAnalytic(true);
    setAccModalOpen(true);
  };

  const openEditChartAccountModal = (acc: ChartAccount) => {
    setEditingAccount(acc);
    setAccCode(acc.codigo);
    setAccName(acc.nome);
    setAccGroup(acc.grupo);
    setAccNature(acc.natureza);
    setAccAnalytic(acc.analitica);
    setAccModalOpen(true);
  };

  const handleSaveChartAccount = (e: FormEvent) => {
    e.preventDefault();
    const codigo = accCode.trim();
    const nome = accName.trim();
    if (!codigo || !nome) {
      onNotify('Informe o código estruturado e o nome da conta contábil.');
      return;
    }

    const parts = codigo.split('.');
    const paiCodigo = parts.length > 1 ? parts.slice(0, -1).join('.') : undefined;

    if (editingAccount) {
      const codeCollision = chartAccounts.some(
        (a) => a.codigo === codigo && a.id !== editingAccount.id && a.codigo !== editingAccount.codigo,
      );
      if (codeCollision) {
        onNotify(`Já existe outra conta com o código ${codigo}.`);
        return;
      }

      onUpdateState(
        (prev) => {
          const existingList = prev.chartAccounts || [];
          const isClientCustom = editingAccount.cli !== '__default__';
          let nextAccounts: ChartAccount[];

          if (isClientCustom && existingList.some((a) => a.id === editingAccount.id)) {
            nextAccounts = existingList.map((a) =>
              a.id === editingAccount.id
                ? {
                    ...a,
                    codigo,
                    nome,
                    grupo: accGroup,
                    natureza: accNature,
                    analitica: accAnalytic,
                    paiCodigo,
                  }
                : a,
            );
          } else {
            // Create or update a client-specific override for this account code
            const overrideAcc: ChartAccount = {
              id:
                existingList.find(
                  (a) => a.cli === effectiveClientId && a.codigo === editingAccount.codigo,
                )?.id || `acc-ovr-${uid()}`,
              cli: effectiveClientId || '__default__',
              codigo,
              nome,
              grupo: accGroup,
              natureza: accNature,
              analitica: accAnalytic,
              paiCodigo,
            };
            const filtered = existingList.filter(
              (a) => !(a.cli === effectiveClientId && a.codigo === editingAccount.codigo),
            );
            nextAccounts = [...filtered, overrideAcc];
          }

          // Cascade updated code/name into journal entry lines for this client
          const nextEntries = (prev.journalEntries || []).map((je) =>
            je.cli === effectiveClientId
              ? {
                  ...je,
                  lines: je.lines.map((ln) =>
                    ln.accountId === editingAccount.id || ln.accountCode === editingAccount.codigo
                      ? { ...ln, accountCode: codigo, accountName: nome }
                      : ln,
                  ),
                }
              : je,
          );

          return {
            ...prev,
            chartAccounts: nextAccounts,
            journalEntries: nextEntries,
          };
        },
        `Editou conta contábil ${codigo} — ${nome}`,
      );

      setAccModalOpen(false);
      setEditingAccount(null);
      onNotify(`Conta contábil ${codigo} atualizada com sucesso.`, true);
      return;
    }

    if (chartAccounts.some((a) => a.codigo === codigo)) {
      onNotify(`Já existe uma conta com o código ${codigo}.`);
      return;
    }

    const newAcc: ChartAccount = {
      id: `acc-custom-${uid()}`,
      cli: effectiveClientId || '__default__',
      codigo,
      nome,
      grupo: accGroup,
      natureza: accNature,
      analitica: accAnalytic,
      paiCodigo,
    };

    onUpdateState(
      (prev) => ({
        ...prev,
        chartAccounts: [...(prev.chartAccounts || []), newAcc],
      }),
      `Incluiu conta contábil ${codigo} — ${nome}`,
    );
    setAccModalOpen(false);
    setAccCode('');
    setAccName('');
    onNotify('Conta contábil adicionada ao Plano de Contas.', true);
  };

  // ===========================================================================
  // Sub-tab 4: Accounting Reports (Balancete, Balanço de Abertura, DRE, Balanço, DFC, DMPL, Notas)
  // ===========================================================================
  const [reportKind, setReportKind] = useState<AccountingReportKind | 'notas' | 'dfc' | 'dmpl'>(
    'balancete',
  );
  const [docTheme, setDocTheme] = useState<DocumentThemeId>(() =>
    normalizeDocumentThemeId(state.config.prest.pdfTheme),
  );
  useEffect(() => {
    setDocTheme(normalizeDocumentThemeId(state.config.prest.pdfTheme));
  }, [state.config.prest.pdfTheme]);
  const [includeTermsInPdf, setIncludeTermsInPdf] = useState(true);
  const [includeDreInPdf, setIncludeDreInPdf] = useState(true);
  const [includeNotesInPdf, setIncludeNotesInPdf] = useState(true);
  const [comparativeMode, setComparativeMode] = useState(false);
  const [priorCutoffDate, setPriorCutoffDate] = useState<string>(
    `${Number(today.slice(0, 4)) - 1}-12-31`,
  );

  const documentAccountant = useMemo(() => resolveDocumentAccountant(state), [state]);

  const activeBookRegistry = useMemo(() => {
    if (!currentClient) return undefined;
    return normalizeBookRegistry(
      state.accountingBookRegistryByClient?.[currentClient.id],
      parseBookNumber(state.balanceTermsByClient?.[currentClient.id]?.livroNumero, 1),
    );
  }, [currentClient, state.accountingBookRegistryByClient, state.balanceTermsByClient]);

  const activeBookTerms: BalanceBookTerms | undefined = useMemo(() => {
    if (!currentClient) return undefined;
    const saved = state.balanceTermsByClient?.[currentClient.id];
    const defaults = buildDefaultBalanceBookTerms(
      currentClient,
      state.config.prest,
      documentAccountant,
      {
        bookType: reportKind === 'balanco_abertura' ? 'balanco_abertura' : 'balanco',
        startDate: periodStart,
        endDate: periodEnd,
      },
    );
    const merged = saved ? { ...defaults, ...saved } : defaults;
    return resolveBookTermsWithSequence(merged, activeBookRegistry, currentClient);
  }, [
    currentClient,
    state.balanceTermsByClient,
    activeBookRegistry,
    state.config.prest,
    documentAccountant,
    reportKind,
    periodStart,
    periodEnd,
  ]);

  const activeExplanatoryNotes: ClientExplanatoryNotes | undefined = useMemo(() => {
    if (!currentClient) return undefined;
    const saved = state.explanatoryNotesByClient?.[currentClient.id];
    if (saved && saved.itens && saved.itens.length > 0) return saved;
    return buildDefaultExplanatoryNotes(currentClient, state.config.prest, {
      exercicio: (periodEnd || today).slice(0, 4),
      balanceSheet,
      dre: accountingDre,
    });
  }, [
    currentClient,
    state.explanatoryNotesByClient,
    state.config.prest,
    periodEnd,
    today,
    balanceSheet,
    accountingDre,
  ]);

  const comparativeBalanceSheet = useMemo(() => {
    if (!comparativeMode || !effectiveClientId || !priorCutoffDate) return undefined;
    const currentYear = (periodEnd || today).slice(0, 4);
    const priorYear = priorCutoffDate.slice(0, 4);
    return calculateComparativeBalanceSheet(
      state.chartAccounts,
      state.journalEntries || [],
      effectiveClientId,
      {
        currentAsOfDate: periodEnd,
        priorAsOfDate: priorCutoffDate,
        currentLabel: periodMonth ? periodMonth : `Atual (${currentYear})`,
        priorLabel: `Anterior (${priorYear})`,
      },
    );
  }, [
    comparativeMode,
    effectiveClientId,
    priorCutoffDate,
    state.chartAccounts,
    state.journalEntries,
    periodEnd,
    periodMonth,
    today,
  ]);

  const comparativeDre = useMemo(() => {
    if (!comparativeMode || !effectiveClientId || !priorCutoffDate) return undefined;
    const currentYear = (periodEnd || today).slice(0, 4);
    const priorYear = priorCutoffDate.slice(0, 4);
    return calculateComparativeDre(
      state.chartAccounts,
      state.journalEntries || [],
      effectiveClientId,
      {
        currentStartDate: periodStart || `${currentYear}-01-01`,
        currentEndDate: periodEnd || `${currentYear}-12-31`,
        priorStartDate: `${priorYear}-01-01`,
        priorEndDate: priorCutoffDate,
        currentLabel: periodMonth ? periodMonth : `Exercício ${currentYear}`,
        priorLabel: `Exercício ${priorYear}`,
      },
    );
  }, [
    comparativeMode,
    effectiveClientId,
    priorCutoffDate,
    state.chartAccounts,
    state.journalEntries,
    periodStart,
    periodEnd,
    periodMonth,
    today,
  ]);

  const handleSaveBookTerms = (terms: BalanceBookTerms) => {
    if (!currentClient) return;
    onUpdateState(
      (prev) => {
        const currentReg = normalizeBookRegistry(
          prev.accountingBookRegistryByClient?.[currentClient.id],
          parseBookNumber(terms.livroNumero, 1),
        );
        const updatedReg =
          currentReg.livrosEmitidos.length === 0
            ? updateFirstBookAndResequence(currentReg, {
                primeiroLivroNumero: parseBookNumber(terms.livroNumero, 1),
                tituloLivro: terms.tituloLivro,
                exercicioInicio: terms.exercicioInicio,
                exercicioFim: terms.exercicioFim,
                nire: terms.nire,
                juntaComercial: terms.juntaComercial,
                textoAbertura: terms.textoAbertura,
                textoEncerramento: terms.textoEncerramento,
                totalFolhas: terms.totalFolhas,
              })
            : currentReg;
        return {
          ...prev,
          balanceTermsByClient: {
            ...(prev.balanceTermsByClient || {}),
            [currentClient.id]: terms,
          },
          accountingBookRegistryByClient: {
            ...(prev.accountingBookRegistryByClient || {}),
            [currentClient.id]: updatedReg,
          },
        };
      },
      `Atualizou Termos de Abertura e Encerramento do Balanço (${currentClient.nome})`,
    );
  };

  const handleSaveExplanatoryNotes = (notes: ClientExplanatoryNotes) => {
    if (!currentClient) return;
    onUpdateState(
      (prev) => ({
        ...prev,
        explanatoryNotesByClient: {
          ...(prev.explanatoryNotesByClient || {}),
          [currentClient.id]: notes,
        },
      }),
      `Atualizou Notas Explicativas (${currentClient.nome})`,
    );
  };

  const handleSaveOpeningBalance = (entry: JournalEntry, isUpdate: boolean) => {
    if (!currentClient) return;
    if (isAccountingDateLocked(activeLockDate, entry.data)) {
      onNotify(
        `Período travado até ${formatDate(activeLockDate)}. Desbloqueie o período em "Livros & Encerramento" antes de alterar o Balanço de Abertura.`,
      );
      return;
    }
    onUpdateState(
      (prev) => ({
        ...prev,
        journalEntries: isUpdate
          ? (prev.journalEntries || []).map((e) => (e.id === entry.id ? entry : e))
          : [entry, ...(prev.journalEntries || [])],
      }),
      `${isUpdate ? 'Atualizou' : 'Gerou'} Balanço de Abertura (${currentClient.nome})`,
    );
  };

  const buildCurrentReportPdf = () => {
    if (
      !currentClient ||
      !trialBalance ||
      !accountingDre ||
      !balanceSheet ||
      !openingBalanceSheet ||
      reportKind === 'notas' ||
      reportKind === 'dfc' ||
      reportKind === 'dmpl'
    ) {
      return null;
    }
    const isOpening = reportKind === 'balanco_abertura';
    const isBalance = reportKind === 'balanco' || isOpening;
    return generateAccountingReportPdf({
      kind: reportKind,
      client: currentClient,
      periodLabel:
        isOpening && openingBalanceSheet.openingDate
          ? `Abertura em ${formatDate(openingBalanceSheet.openingDate)}`
          : comparativeMode && (reportKind === 'balanco' || reportKind === 'dre')
            ? `${periodLabel} × Até ${formatDate(priorCutoffDate)}`
            : periodLabel,
      provider: state.config.prest,
      accountant: documentAccountant,
      trialBalance,
      dre: accountingDre,
      balanceSheet: isOpening ? openingBalanceSheet : balanceSheet,
      comparativeBalanceSheet:
        reportKind === 'balanco' && comparativeMode ? comparativeBalanceSheet : undefined,
      comparativeDre:
        (reportKind === 'dre' || reportKind === 'balanco') && comparativeMode
          ? comparativeDre
          : undefined,
      explanatoryNotes: activeExplanatoryNotes,
      terms: activeBookTerms,
      chartAccounts,
      themeId: docTheme,
      includeTerms: isBalance ? includeTermsInPdf : false,
      includeDre: reportKind === 'balanco' ? includeDreInPdf : false,
      includeNotes: reportKind === 'balanco' ? includeNotesInPdf : false,
    });
  };

  const handleExportPdf = async () => {
    const generated = buildCurrentReportPdf();
    if (!generated || reportKind === 'notas' || reportKind === 'dfc' || reportKind === 'dmpl') {
      return;
    }
    await triggerDownload(generated.filename, generated.blob);

    const isBalanceBook =
      (reportKind === 'balanco' || reportKind === 'balanco_abertura') &&
      includeTermsInPdf &&
      currentClient &&
      activeBookRegistry?.controleAutomatico &&
      activeBookTerms;

    if (isBalanceBook) {
      const regRes = registerIssuedBook(activeBookRegistry, {
        tipo: reportKind === 'balanco_abertura' ? 'balanco_abertura' : 'balanco',
        titulo: activeBookTerms.tituloLivro,
        exercicioInicio: activeBookTerms.exercicioInicio,
        exercicioFim: activeBookTerms.exercicioFim,
        totalFolhas: generated.totalPages,
        origem: 'emissao_pdf',
        nire: activeBookTerms.nire,
        juntaComercial: activeBookTerms.juntaComercial,
        textoAbertura: activeBookTerms.textoAbertura,
        textoEncerramento: activeBookTerms.textoEncerramento,
      });
      const upcomingFormatted = formatBookNumber(getNextSequentialBookNumber(regRes.registry));
      onUpdateState(
        (prev) => ({
          ...prev,
          accountingBookRegistryByClient: {
            ...(prev.accountingBookRegistryByClient || {}),
            [currentClient.id]: regRes.registry,
          },
          balanceTermsByClient: {
            ...(prev.balanceTermsByClient || {}),
            [currentClient.id]: {
              ...activeBookTerms,
              livroNumero: upcomingFormatted,
            },
          },
        }),
        `Emitiu ${REPORT_TITLES[reportKind]} — Livro nº ${regRes.book.numeroFormatado} (${currentClient.nome})`,
      );
      onNotify(
        `${REPORT_TITLES[reportKind]} (Livro nº ${regRes.book.numeroFormatado}, ${generated.totalPages} folha(s)) baixado e registrado na sequência automática.`,
        true,
      );
      return;
    }

    onNotify(
      `${REPORT_TITLES[reportKind]} pronto para impressão (${generated.totalPages} folha(s)) baixado em PDF.`,
      true,
    );
  };

  const handlePreviewPdf = () => {
    const generated = buildCurrentReportPdf();
    if (!generated) return;
    if (onPreviewFile) {
      onPreviewFile(
        buildPdfPreviewTarget({
          name: generated.filename,
          blob: generated.blob,
        }),
      );
    } else {
      triggerDownload(generated.filename, generated.blob);
    }
  };

  const handleExportCsv = async () => {
    if (
      !currentClient ||
      !trialBalance ||
      !accountingDre ||
      !balanceSheet ||
      !openingBalanceSheet ||
      reportKind === 'notas' ||
      reportKind === 'dfc' ||
      reportKind === 'dmpl'
    ) {
      return;
    }
    let csv = '';
    if (reportKind === 'balancete') {
      csv = formatCsvContent(
        ['Código', 'Conta', 'Tipo', 'Débitos', 'Créditos', 'Saldo Devedor', 'Saldo Credor'],
        trialBalance.rows.map((r) => [
          r.codigo,
          r.nome,
          r.analitica ? 'Analítica' : 'Sintética',
          r.debitos.toFixed(2),
          r.creditos.toFixed(2),
          r.saldoDevedor.toFixed(2),
          r.saldoCredor.toFixed(2),
        ]),
      );
    } else if (reportKind === 'dre') {
      if (comparativeMode && comparativeDre) {
        csv = formatCsvContent(
          ['Código', 'Linha DRE', comparativeDre.currentLabel, comparativeDre.priorLabel, 'Var. R$', 'Var. %'],
          comparativeDre.rows.map((r) => [
            r.codigo || '',
            r.label,
            r.valorAtual.toFixed(2),
            r.valorAnterior.toFixed(2),
            r.variacaoAbsoluta.toFixed(2),
            r.variacaoPct === null ? '' : `${r.variacaoPct.toFixed(2)}%`,
          ]),
        );
      } else {
        csv = formatCsvContent(
          ['Código', 'Linha DRE', 'Valor (R$)'],
          accountingDre.lines.map((l) => [l.codigo || '', l.label, l.valor.toFixed(2)]),
        );
      }
    } else {
      const targetBs = reportKind === 'balanco_abertura' ? openingBalanceSheet : balanceSheet;
      const bsRows: Array<[string, string, string, string]> = [
        ...targetBs.ativoCirculante.map((x): [string, string, string, string] => [
          'Ativo Circulante',
          x.codigo,
          x.nome,
          x.valor.toFixed(2),
        ]),
        ...targetBs.ativoNaoCirculante.map((x): [string, string, string, string] => [
          'Ativo Não Circulante',
          x.codigo,
          x.nome,
          x.valor.toFixed(2),
        ]),
        ...targetBs.passivoCirculante.map((x): [string, string, string, string] => [
          'Passivo Circulante',
          x.codigo,
          x.nome,
          x.valor.toFixed(2),
        ]),
        ...targetBs.passivoNaoCirculante.map((x): [string, string, string, string] => [
          'Passivo Não Circulante',
          x.codigo,
          x.nome,
          x.valor.toFixed(2),
        ]),
        ...targetBs.patrimonioLiquido.map((x): [string, string, string, string] => [
          'Patrimônio Líquido',
          x.codigo,
          x.nome,
          x.valor.toFixed(2),
        ]),
      ];
      csv = formatCsvContent(['Grupo', 'Código', 'Conta', 'Saldo (R$)'], bsRows);
    }
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    await triggerDownload(`${reportKind}-${effectiveClientId}-${today}.csv`, blob);
    onNotify(`${REPORT_TITLES[reportKind]} exportado em CSV.`, true);
  };

  if (!currentClient) {
    return (
      <div className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] p-8 text-center text-sm text-[#4B5A73] dark:text-[#B3BFD3]">
        Cadastre ao menos uma empresa cliente em Gestão de Clientes para iniciar a escrituração contábil.
      </div>
    );
  }

  const pendingAutoSyncTooltip = [
    pendingAutoSync.summary.bookkeeping ? `${pendingAutoSync.summary.bookkeeping} Escrituração` : '',
    pendingAutoSync.summary.fiscal ? `${pendingAutoSync.summary.fiscal} Fiscal XML` : '',
    pendingAutoSync.summary.finance ? `${pendingAutoSync.summary.finance} Financeiro` : '',
    pendingAutoSync.summary.payroll ? `${pendingAutoSync.summary.payroll} Folha DP` : '',
  ]
    .filter(Boolean)
    .join(' · ');

  const showSummaryKpis = primaryTab === 'relatorios';

  return (
    <div className="space-y-4">
      {/* Unified Streamlined Command Bar: Context + Auto-Sync + 3 Essential Primary Tabs */}
      <div className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] overflow-hidden">
        <div className="px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3 min-w-0 max-w-full">
            <label className="text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3] flex items-center gap-2 min-w-0 max-w-full">
              <span className="shrink-0">Empresa</span>
              <select
                aria-label="Selecionar empresa contabilidade"
                value={effectiveClientId}
                onChange={(e) => handleChangeClient(e.target.value)}
                className="min-w-0 max-w-full flex-1 sm:flex-none rounded-lg border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-1.5 text-xs font-bold text-[#0B1F40] dark:text-[#F1F3F8] truncate"
              >
                {state.c.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.nome} ({TAX_REGIME_SHORT_LABELS[c.regime || 'simples_nacional']})
                  </option>
                ))}
              </select>
            </label>

            <div className="flex items-center gap-2 text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
              <label className="flex items-center gap-2">
                <span>Competência</span>
                <input
                  type="month"
                  value={periodMonth || activeCompetencia}
                  onChange={(e) => handleChangePeriodMonth(e.target.value)}
                  aria-label="Filtrar competência contábil"
                  data-testid="accounting-competencia-input"
                  className="rounded-lg border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-2.5 py-1.5 text-xs font-mono-num font-bold text-[#0B1F40] dark:text-[#F1F3F8]"
                />
              </label>
              <button
                type="button"
                onClick={() => handleChangePeriodMonth(periodMonth ? '' : activeCompetencia)}
                title={
                  periodMonth
                    ? 'Alternar demonstrações e lançamentos para o Acumulado Geral'
                    : 'Filtrar lançamentos e demonstrações apenas pela competência selecionada'
                }
                className={`rounded-lg px-2 py-1 text-[11px] font-bold transition cursor-pointer whitespace-nowrap ${
                  periodMonth
                    ? 'border border-[#E0E4EC] dark:border-[#22314D] text-[#4B5A73] dark:text-[#B3BFD3] hover:text-[#0B1F40] dark:hover:text-white'
                    : 'bg-[#FDF9EC] dark:bg-[#2A261C] border border-[#8C6A12]/35 text-[#8C6A12] dark:text-[#D4A437]'
                }`}
              >
                {periodMonth ? 'Ver acumulado' : 'Acumulado'}
              </button>
            </div>

            {activeLockDate && (
              <button
                type="button"
                onClick={() => {
                  setPrimaryTab('livros_encerramento');
                  setClosingBooksSection('encerramento');
                }}
                title={`Período travado até ${formatDate(activeLockDate)}. Clique para gerenciar trava.`}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#8C6A12]/35 bg-[#FDF9EC] dark:bg-[#2A261C] px-2.5 py-1 text-[11px] font-bold text-[#8C6A12] dark:text-[#D4A437] hover:brightness-95 cursor-pointer whitespace-nowrap"
              >
                <Lock className="h-3 w-3 shrink-0" />
                Trava até {formatDate(activeLockDate)}
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {pendingAutoSync.summary.total > 0 ? (
              <button
                type="button"
                onClick={() => handleSyncAutomaticPostings(false)}
                data-testid="btn-accounting-auto-sync"
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#0E7A4F]/40 bg-[#0E7A4F]/10 text-[#0E7A4F] dark:text-[#4CC38A] hover:bg-[#0E7A4F]/20 px-3 py-1.5 text-xs font-bold transition cursor-pointer whitespace-nowrap"
                title={`Contabilizar automaticamente: ${pendingAutoSyncTooltip}`}
              >
                <RefreshCw className="h-3.5 w-3.5" />
                Sincronizar ({pendingAutoSync.summary.total})
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setAutoSyncEnabled((v) => !v)}
                data-testid="btn-accounting-autosync-toggle"
                title={
                  autoSyncEnabled
                    ? 'Sincronização automática ativa: Fiscal, Financeiro e Folha são contabilizados sem intervenção manual.'
                    : 'Sincronização automática pausada. Clique para reativar.'
                }
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#E0E4EC] dark:border-[#22314D] px-2.5 py-1.5 text-[11px] font-bold text-[#4B5A73] dark:text-[#B3BFD3] hover:text-[#0B1F40] dark:hover:text-white cursor-pointer whitespace-nowrap"
              >
                <CheckCircle2
                  className={`h-3.5 w-3.5 ${
                    autoSyncEnabled
                      ? 'text-[#0E7A4F] dark:text-[#4CC38A]'
                      : 'text-[#94A3B8]'
                  }`}
                />
                {autoSyncEnabled ? 'Auto-sync ativo' : 'Auto-sync pausado'}
              </button>
            )}

            <button
              type="button"
              onClick={() => setChartModalOpen(true)}
              data-testid="btn-accounting-open-chart-modal"
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#0D192D] text-[#0B1F40] dark:text-[#F1F3F8] hover:bg-[#F4F6FA] dark:hover:bg-[#17263F] px-3 py-1.5 text-xs font-bold cursor-pointer whitespace-nowrap"
            >
              <FolderTree className="h-3.5 w-3.5 text-[#8C6A12] dark:text-[#D4A437]" />
              Plano de Contas
            </button>

            <button
              type="button"
              onClick={() => setUnifiedReportOpen(true)}
              data-testid="btn-accounting-unified-report"
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#0284C7]/40 bg-[#F0F9FF] dark:bg-[#0284C7]/15 text-[#0369A1] dark:text-[#7DD3FC] hover:brightness-95 px-3 py-1.5 text-xs font-bold cursor-pointer whitespace-nowrap"
            >
              <FileText className="h-3.5 w-3.5" />
              Relatório PDF
            </button>

            <button
              type="button"
              onClick={() => openNewJournalModal()}
              data-testid="btn-accounting-new-entry"
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#0B1F40] dark:bg-[#D4A437] text-white dark:text-[#1A1305] px-3.5 py-1.5 text-xs font-bold hover:brightness-110 cursor-pointer whitespace-nowrap"
            >
              <Plus className="h-3.5 w-3.5" />
              Novo lançamento
            </button>
          </div>
        </div>

        {/* ONLY 3 Essential Primary Tabs (Zero Central, Zero redundant pipeline bar) */}
        <div className="px-4 border-t border-[#E0E4EC] dark:border-[#22314D] flex items-center justify-between gap-2">
          <nav
            aria-label="Seções do módulo contábil"
            className="flex items-center gap-1 overflow-x-auto"
          >
            {ACCOUNTING_PRIMARY_TABS.map((tab) => {
              const isActive = primaryTab === tab.id;
              const badge = tab.id === 'lancamentos' ? clientJournalEntries.length : null;
              const TabIcon =
                tab.id === 'lancamentos'
                  ? BookOpen
                  : tab.id === 'relatorios'
                    ? Scale
                    : FileCheck2;

              return (
                <button
                  key={tab.id}
                  type="button"
                  data-testid={`accounting-tab-${tab.id}`}
                  onClick={() => setPrimaryTab(tab.id)}
                  title={tab.shortDescription}
                  className={`relative inline-flex items-center gap-2 px-3.5 py-2.5 text-xs font-extrabold transition cursor-pointer whitespace-nowrap border-b-2 -mb-px ${
                    isActive
                      ? 'border-[#0B1F40] dark:border-[#D4A437] text-[#0B1F40] dark:text-[#F1F3F8]'
                      : 'border-transparent text-[#4B5A73] dark:text-[#B3BFD3] hover:text-[#0B1F40] dark:hover:text-[#F1F3F8]'
                  }`}
                >
                  <TabIcon className="h-3.5 w-3.5 shrink-0" />
                  <span>{tab.label}</span>
                  {badge !== null && (
                    <span className="font-mono-num text-[11px] font-bold opacity-75">
                      ({badge})
                    </span>
                  )}
                </button>
              );
            })}
          </nav>

          <div className="hidden md:flex items-center gap-2 text-[11px] font-mono-num text-[#4B5A73] dark:text-[#9DB2CE] whitespace-nowrap">
            <span>{periodLabel}</span>
            <span aria-hidden="true">·</span>
            <span
              className={
                trialBalance?.balanced
                  ? 'text-[#0E7A4F] dark:text-[#4CC38A] font-semibold'
                  : 'text-[#B03A2E] dark:text-[#F07B6E] font-semibold'
              }
            >
              {trialBalance?.balanced ? 'Partidas equilibradas' : 'Verificar partidas'}
            </span>
          </div>
        </div>
      </div>

      {/* Conditional 1-Click Client Intake Auto-Posting Strip (only renders when client submissions exist) */}
      {openClientIntakes.length > 0 && (
        <div
          data-testid="accounting-client-intakes-strip"
          className="rounded-xl border border-[#8C6A12]/30 bg-[#FDF9EC] dark:bg-[#2A261C]/60 px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs"
        >
          <span className="font-semibold text-[#0B1F40] dark:text-[#F1F3F8]">
            {openClientIntakes.length} envio(s) do Portal do Cliente aguardando contabilização para {currentClient.nome}.
          </span>
          <button
            type="button"
            onClick={handleAutoProcessClientIntakes}
            data-testid="btn-accounting-auto-process-intakes"
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#0E7A4F] text-white px-3 py-1.5 text-xs font-bold hover:brightness-110 cursor-pointer whitespace-nowrap"
          >
            <CheckCircle2 className="h-3.5 w-3.5" />
            Contabilizar automaticamente
          </button>
        </div>
      )}

      {/* PRIMARY TAB 1: LANÇAMENTOS (2 clean sections: Partidas Dobradas | Conciliação .OFX) */}
      {primaryTab === 'lancamentos' && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="inline-flex items-center gap-0.5 rounded-xl bg-[#F1F3F9] dark:bg-[#17263F] p-1 border border-[#E0E4EC] dark:border-[#22314D]">
            {(
              [
                ['diario', `Partidas Dobradas (${clientJournalEntries.length})`],
                ['ofx', 'Conciliação .OFX'],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                data-testid={`accounting-entries-sub-${id}`}
                onClick={() => setEntriesSection(id)}
                className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer whitespace-nowrap ${
                  entriesSection === id
                    ? 'bg-white dark:bg-[#111F36] text-[#0B1F40] dark:text-[#F1F3F8] shadow-xs'
                    : 'text-[#4B5A73] dark:text-[#B3BFD3] hover:text-[#0B1F40] dark:hover:text-[#F1F3F8]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Summary KPIs (exclusively on Demonstrações) */}
      {showSummaryKpis && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <KpiCard
            title="Lançamentos"
            value={String(clientJournalEntries.length)}
            subtitle={periodLabel}
            accentColor="#0B1F40"
          />
          <KpiCard
            title="Total do Ativo"
            value={brl(balanceSheet?.totalAtivo || 0)}
            subtitle="Balanço Patrimonial"
            accentColor="#0E7A4F"
          />
          <KpiCard
            title="Receita Líquida"
            value={brl(accountingDre?.receitaLiquida || 0)}
            subtitle={`Bruta: ${brl(accountingDre?.receitaBruta || 0)}`}
            accentColor="#C9A23A"
          />
          <KpiCard
            title="Resultado Líquido"
            value={brl(accountingDre?.lucroLiquido || 0)}
            subtitle={
              (accountingDre?.receitaLiquida || 0) > 0
                ? `Margem ${(((accountingDre?.lucroLiquido || 0) / (accountingDre?.receitaLiquida || 1)) * 100).toFixed(1).replace('.', ',')}% · ${trialBalance?.balanced ? 'Equilibrado' : 'Verificar'}`
                : trialBalance?.balanced
                  ? 'Débitos = Créditos'
                  : 'Verificar partidas'
            }
            accentColor={(accountingDre?.lucroLiquido || 0) >= 0 ? '#0E7A4F' : '#B03A2E'}
          />
        </div>
      )}

      {/* LANÇAMENTOS -> PARTIDAS DOBRADAS */}
      {primaryTab === 'lancamentos' && entriesSection === 'diario' && (
        <section className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] overflow-hidden">
          <div className="px-4 py-2.5 border-b border-[#E0E4EC] dark:border-[#22314D] flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <BookOpen className="h-4 w-4 text-[#8C6A12] dark:text-[#D4A437]" />
              <h3 className="text-sm font-extrabold text-[#0B1F40] dark:text-[#F1F3F8]">
                Lançamentos — Partidas Dobradas
              </h3>
            </div>
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs font-mono-num text-[#4B5A73] dark:text-[#B3BFD3]">
              <span>{clientJournalEntries.length} lançamento(s)</span>
              <span aria-hidden="true">·</span>
              <span>Ativo {brl(balanceSheet?.totalAtivo || 0)}</span>
              <span aria-hidden="true">·</span>
              <span
                className={
                  (accountingDre?.lucroLiquido || 0) >= 0
                    ? 'font-bold text-[#0E7A4F] dark:text-[#4CC38A]'
                    : 'font-bold text-[#B03A2E] dark:text-[#F07B6E]'
                }
              >
                Resultado {brl(accountingDre?.lucroLiquido || 0)}
              </span>
              <span aria-hidden="true">·</span>
              <span
                className={
                  trialBalance?.balanced
                    ? 'text-[#0E7A4F] dark:text-[#4CC38A] font-semibold'
                    : 'text-[#B03A2E] dark:text-[#F07B6E] font-semibold'
                }
              >
                {trialBalance?.balanced ? 'Equilibrado' : 'Verificar partidas'}
              </span>
            </div>
          </div>

          {clientJournalEntries.length > 0 && (
            <div className="px-4 py-2 border-b border-[#E0E4EC] dark:border-[#22314D] bg-[#F8FAFD] dark:bg-[#0D192D] flex flex-wrap items-center gap-2">
              <div className="relative flex-1 min-w-[200px]">
                <Search className="h-3.5 w-3.5 text-[#64748B] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="search"
                  data-testid="accounting-entries-search"
                  aria-label="Buscar lançamentos por histórico, documento ou conta"
                  value={entrySearch}
                  onChange={(e) => setEntrySearch(e.target.value)}
                  placeholder="Buscar histórico, nº documento ou código da conta..."
                  className="w-full rounded-lg border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] pl-8 pr-3 py-1.5 text-xs text-[#0B1F40] dark:text-[#F1F3F8]"
                />
              </div>
              <select
                data-testid="accounting-entries-origin-filter"
                aria-label="Filtrar lançamentos por origem"
                value={entryOriginFilter}
                onChange={(e) => setEntryOriginFilter(e.target.value)}
                className="rounded-lg border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] px-2.5 py-1.5 text-xs font-semibold text-[#0B1F40] dark:text-[#F1F3F8]"
              >
                <option value="todas">Todas as origens</option>
                <option value="manual">Manual</option>
                <option value="escrituracao">Escrituração / Auto-sync</option>
                <option value="ofx">Conciliação .OFX</option>
                <option value="fiscal">Fiscal XML</option>
                <option value="financeiro">Financeiro</option>
                <option value="folha">Folha DP</option>
                <option value="abertura">Balanço de Abertura</option>
                <option value="encerramento">Encerramento (ARE)</option>
              </select>
              {(entrySearch.trim() || entryOriginFilter !== 'todas') && (
                <button
                  type="button"
                  onClick={() => {
                    setEntrySearch('');
                    setEntryOriginFilter('todas');
                  }}
                  className="text-xs font-bold text-[#8C6A12] dark:text-[#D4A437] hover:underline px-1 cursor-pointer whitespace-nowrap"
                >
                  Limpar filtros
                </button>
              )}
            </div>
          )}

          {(() => {
            const q = entrySearch.trim().toLowerCase();
            const visibleEntries = clientJournalEntries.filter((entry) => {
              if (entryOriginFilter !== 'todas' && (entry.origem || 'manual') !== entryOriginFilter) {
                return false;
              }
              if (!q) return true;
              const hay = [
                entry.numero,
                entry.historico,
                entry.documentoRef || '',
                formatDate(entry.data),
                ...entry.lines.map((l) => `${l.accountCode} ${l.accountName}`),
              ]
                .join(' ')
                .toLowerCase();
              return hay.includes(q);
            });

            if (visibleEntries.length === 0) {
              return (
                <div className="p-8 text-center text-sm text-[#4B5A73] dark:text-[#B3BFD3]">
                  {clientJournalEntries.length > 0
                    ? 'Nenhum lançamento encontrado para os filtros informados.'
                    : `Nenhum lançamento contábil registrado para ${currentClient.nome} neste período.`}
                </div>
              );
            }

            return (
            <div className="divide-y divide-[#E0E4EC] dark:divide-[#22314D]">
              {visibleEntries.map((entry) => {
                const totalDeb = entry.lines
                  .filter((l) => l.tipo === 'D')
                  .reduce((s, l) => s + l.valor, 0);
                return (
                  <div key={entry.id} className="p-4 space-y-2 hover:bg-[#F8FAFD] dark:hover:bg-[#0D192D]/60">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span className="font-mono-num font-extrabold text-[#0B1F40] dark:text-[#D4A437]">
                          Nº {entry.numero}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono-num font-semibold text-[#4B5A73] dark:text-[#B3BFD3]">
                          {formatDate(entry.data)}
                        </span>
                        {entry.documentoRef && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono-num text-[#4B5A73] dark:text-[#B3BFD3]">
                              Doc. {entry.documentoRef}
                            </span>
                          </>
                        )}
                        <span aria-hidden="true">·</span>
                        <span className="uppercase tracking-wider text-[10px] font-extrabold text-[#4B5A73] dark:text-[#B3BFD3]">
                          {JOURNAL_ORIGIN_LABELS[entry.origem || 'manual']}
                        </span>
                        {entry.estornado && (
                          <span className="rounded border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 px-1.5 py-0.5 text-[10px] font-bold text-rose-700 dark:text-rose-300">
                            Estornado
                          </span>
                        )}
                        {entry.estornoDeId && (
                          <span className="rounded border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 px-1.5 py-0.5 text-[10px] font-bold text-amber-800 dark:text-amber-300">
                            Lançamento de Estorno
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-1.5">
                        <span className="font-mono-num text-sm font-extrabold text-[#0B1F40] dark:text-[#F1F3F8] mr-1">
                          {brl(totalDeb)}
                        </span>
                        {!entry.estornado && !entry.estornoDeId && (
                          <button
                            type="button"
                            data-testid={`btn-estornar-${entry.id}`}
                            onClick={() => {
                              setReversalTarget(entry);
                              setReversalReason('');
                            }}
                            title="Registrar estorno formal (mantém histórico imutável conforme ITG 2000)"
                            className="inline-flex items-center gap-1 rounded-lg border border-amber-300 dark:border-amber-800 bg-amber-50/70 dark:bg-amber-950/30 px-2 py-1 text-[11px] font-bold text-amber-900 dark:text-amber-200 hover:bg-amber-100 cursor-pointer"
                          >
                            <RotateCcw className="h-3 w-3" />
                            Estornar
                          </button>
                        )}
                        {!entry.estornado && !entry.estornoDeId && (
                          <button
                            type="button"
                            data-testid={`btn-duplicar-${entry.id}`}
                            onClick={() => openDuplicateJournalModal(entry)}
                            title="Duplicar lançamento recorrente"
                            aria-label={`Duplicar lançamento ${entry.numero}`}
                            className="p-1.5 rounded-lg border border-[#E0E4EC] dark:border-[#22314D] text-[#4B5A73] dark:text-[#B3BFD3] hover:text-[#0B1F40] dark:hover:text-white hover:bg-[#F1F3F9] dark:hover:bg-[#17263F] cursor-pointer"
                          >
                            <Copy className="h-3.5 w-3.5" />
                          </button>
                        )}
                        {!entry.intakeId && !entry.estornado && !entry.estornoDeId && (
                          <button
                            type="button"
                            onClick={() => openEditJournalModal(entry)}
                            title="Editar lançamento"
                            aria-label={`Editar lançamento ${entry.numero}`}
                            className="p-1.5 rounded-lg border border-[#E0E4EC] dark:border-[#22314D] text-[#0B1F40] dark:text-[#D4A437] hover:bg-[#F1F3F9] dark:hover:bg-[#17263F] cursor-pointer"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </button>
                        )}
                        {canDelete && !entry.intakeId && !entry.estornado && !entry.estornoDeId && (
                          <button
                            type="button"
                            onClick={() => {
                              if (isAccountingDateLocked(activeLockDate, entry.data)) {
                                onNotify(
                                  `Exclusão bloqueada: lançamento de ${formatDate(entry.data)} pertence ao período travado até ${formatDate(activeLockDate)}.`,
                                );
                                return;
                              }
                              setDeleteEntryTarget(entry);
                            }}
                            title={
                              isAccountingDateLocked(activeLockDate, entry.data)
                                ? `Período travado até ${formatDate(activeLockDate)}`
                                : 'Excluir lançamento'
                            }
                            aria-label={`Excluir lançamento ${entry.numero}`}
                            className="p-1.5 rounded-lg text-[#B03A2E] dark:text-[#F07B6E] hover:bg-[#FEF2F2] dark:hover:bg-[#2A1B22] cursor-pointer"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="text-sm font-bold text-[#0B1F40] dark:text-[#F1F3F8]">
                      {entry.historico}
                    </div>
                    {(entry.enviadoPor || entry.aprovadoPor || entry.processadoPor) && (
                      <div className="text-[11px] text-[#5B6B85] dark:text-[#9BB0CC] flex flex-wrap items-center gap-x-3 gap-y-0.5">
                        {entry.enviadoPor && (
                          <span>
                            Origem ({entry.sourceActorRole === 'cliente' ? 'Portal do Cliente' : 'Contador'}):{' '}
                            <strong>{entry.enviadoPor}</strong>
                          </span>
                        )}
                        {entry.aprovadoPor && (
                          <span>
                            Aprovado por: <strong>{entry.aprovadoPor}</strong>
                          </span>
                        )}
                        {entry.processadoPor && (
                          <span>
                            Processado por: <strong>{entry.processadoPor}</strong>
                          </span>
                        )}
                      </div>
                    )}

                    <div className="rounded-lg border border-[#E0E4EC] dark:border-[#22314D] bg-[#F8FAFD] dark:bg-[#0A1424] divide-y divide-[#E0E4EC] dark:divide-[#22314D] text-xs">
                      {entry.lines.map((line) => (
                        <div
                          key={line.id}
                          className="px-3 py-1.5 flex items-center justify-between gap-2"
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <span
                              className={`font-mono-num font-extrabold w-4 text-center ${
                                line.tipo === 'D'
                                  ? 'text-[#0B1F40] dark:text-[#7FA6EB]'
                                  : 'text-[#0E7A4F] dark:text-[#4CC38A]'
                              }`}
                            >
                              {line.tipo}
                            </span>
                            <span className="font-mono-num text-[#4B5A73] dark:text-[#B3BFD3]">
                              {line.accountCode}
                            </span>
                            <span className="truncate font-medium">{line.accountName}</span>
                          </div>
                          <span className="font-mono-num font-bold shrink-0">
                            {brl(line.valor)}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
            );
          })()}
        </section>
      )}

      {/* LANÇAMENTOS -> CONCILIAÇÃO BANCÁRIA (.OFX) */}
      {primaryTab === 'lancamentos' && entriesSection === 'ofx' && (
        <section className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] p-4 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-extrabold text-[#0B1F40] dark:text-[#F1F3F8] flex items-center gap-2">
                <Landmark className="h-4 w-4 text-[#8C6A12] dark:text-[#D4A437]" />
                Importador e Conciliação de Extrato Bancário (.OFX)
              </h3>
              <p className="text-xs text-[#4B5A73] dark:text-[#B3BFD3]">
                Importe o arquivo .OFX do banco, classifique a conta de contrapartida e gere lançamentos equilibrados automaticamente (com detecção de FITID duplicado).
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                data-testid="btn-ofx-load-sample"
                onClick={() => loadParsedOfxText(buildSampleOfxContent(today))}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F1F3F9] dark:bg-[#17263F] px-3 py-2 text-xs font-bold cursor-pointer whitespace-nowrap"
              >
                <FileCheck2 className="h-3.5 w-3.5 text-[#8C6A12] dark:text-[#D4A437]" />
                Carregar extrato .OFX de exemplo
              </button>
              <button
                type="button"
                onClick={() => ofxFileRef.current?.click()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#0B1F40] dark:bg-[#D4A437] text-white dark:text-[#1A1305] px-3.5 py-2 text-xs font-bold cursor-pointer whitespace-nowrap"
              >
                <Upload className="h-3.5 w-3.5" />
                Selecionar arquivo .OFX
              </button>
              <input
                ref={ofxFileRef}
                type="file"
                accept=".ofx,.qfx,.xml,.txt"
                onChange={handleOfxUpload}
                className="hidden"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F8FAFD] dark:bg-[#0D192D] p-3">
            <label className="text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
              Conta bancária contábil de destino
              <select
                value={ofxBankAccountId}
                onChange={(e) => setOfxBankAccountId(e.target.value)}
                className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] px-3 py-1.5 text-xs font-semibold text-[#0B1F40] dark:text-[#F1F3F8]"
              >
                {(bankAccounts.length > 0 ? bankAccounts : analyticAccounts).map((acc) => (
                  <option key={acc.id} value={acc.id}>
                    {acc.codigo} — {acc.nome}
                  </option>
                ))}
              </select>
            </label>

            <div className="flex items-center justify-between text-xs px-2">
              {ofxMeta ? (
                <div className="space-y-0.5">
                  <div className="font-bold text-[#0B1F40] dark:text-[#F1F3F8]">
                    Banco {ofxMeta.bankId || '—'} · Conta {ofxMeta.accountId || '—'}
                  </div>
                  {ofxMeta.ledgerBalance !== undefined && (
                    <div className="text-[#4B5A73] dark:text-[#B3BFD3] font-mono-num">
                      Saldo final do extrato: {brl(ofxMeta.ledgerBalance)}
                    </div>
                  )}
                </div>
              ) : (
                <span className="text-[#4B5A73] dark:text-[#B3BFD3]">
                  Nenhum arquivo .OFX carregado na fila atual.
                </span>
              )}

              {ofxRows.some((r) => r.selected && !r.alreadyReconciled) && (
                <button
                  type="button"
                  data-testid="btn-ofx-reconcile"
                  onClick={handleReconcileOfx}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#0E7A4F] text-white px-3.5 py-2 text-xs font-bold hover:brightness-110 cursor-pointer whitespace-nowrap"
                >
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  Conciliar automaticamente ({ofxRows.filter((r) => r.selected && !r.alreadyReconciled).length})
                </button>
              )}
            </div>
          </div>

          {ofxRows.length > 0 && (
            <div className="overflow-x-auto rounded-xl border border-[#E0E4EC] dark:border-[#22314D]">
              <table className="w-full text-xs border-collapse min-w-[740px]">
                <thead>
                  <tr className="bg-[#F1F3F9] dark:bg-[#17263F] text-left font-bold uppercase tracking-wider text-[#4B5A73] dark:text-[#B3BFD3]">
                    <th className="px-3 py-2.5 w-10">Sel.</th>
                    <th className="px-3 py-2.5">Data</th>
                    <th className="px-3 py-2.5">Histórico / FITID</th>
                    <th className="px-3 py-2.5">Conta Contrapartida (Plano de Contas)</th>
                    <th className="px-3 py-2.5 text-right">Valor</th>
                    <th className="px-3 py-2.5">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E0E4EC] dark:divide-[#22314D]">
                  {ofxRows.map((row) => (
                    <tr key={row.fitid} className="hover:bg-[#F8FAFD] dark:hover:bg-[#17263F]/40">
                      <td className="px-3 py-2">
                        <input
                          type="checkbox"
                          disabled={row.alreadyReconciled}
                          checked={row.selected}
                          onChange={(e) =>
                            setOfxRows((prev) =>
                              prev.map((x) =>
                                x.fitid === row.fitid ? { ...x, selected: e.target.checked } : x,
                              ),
                            )
                          }
                          className="h-4 w-4 accent-[#0B1F40]"
                        />
                      </td>
                      <td className="px-3 py-2 font-mono-num whitespace-nowrap">
                        {formatDate(row.data)}
                      </td>
                      <td className="px-3 py-2">
                        <div className="font-bold text-[#0B1F40] dark:text-[#F1F3F8]">
                          {row.nome}
                        </div>
                        <div className="text-[11px] text-[#4B5A73] dark:text-[#B3BFD3] font-mono-num">
                          FITID {row.fitid}
                          {row.memo && row.memo !== row.nome ? ` · ${row.memo}` : ''}
                        </div>
                      </td>
                      <td className="px-3 py-2">
                        <select
                          disabled={row.alreadyReconciled}
                          value={row.counterAccountId}
                          onChange={(e) =>
                            setOfxRows((prev) =>
                              prev.map((x) =>
                                x.fitid === row.fitid
                                  ? { ...x, counterAccountId: e.target.value }
                                  : x,
                              ),
                            )
                          }
                          className="w-full max-w-xs rounded-lg border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-2 py-1 text-xs"
                        >
                          {analyticAccounts.map((acc) => (
                            <option key={acc.id} value={acc.id}>
                              {acc.codigo} — {acc.nome}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td
                        className={`px-3 py-2 text-right font-mono-num font-bold whitespace-nowrap ${
                          row.valor >= 0
                            ? 'text-[#0E7A4F] dark:text-[#4CC38A]'
                            : 'text-[#B03A2E] dark:text-[#F07B6E]'
                        }`}
                      >
                        {row.valor >= 0 ? `+ ${brl(row.valor)}` : `- ${brl(Math.abs(row.valor))}`}
                      </td>
                      <td className="px-3 py-2 whitespace-nowrap">
                        <StatusLabel
                          tone={row.alreadyReconciled ? 'success' : 'warning'}
                          label={row.alreadyReconciled ? 'Conciliado' : 'Pendente'}
                          showCheck={row.alreadyReconciled}
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {/* PRIMARY TAB 2: DEMONSTRAÇÕES CONTÁBEIS EM TEMPO REAL */}
      {primaryTab === 'relatorios' &&
        trialBalance &&
        accountingDre &&
        balanceSheet &&
        openingBalanceSheet && (
          <section className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] p-4 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <div className="inline-flex flex-wrap rounded-xl bg-[#F1F3F9] dark:bg-[#17263F] p-1 border border-[#E0E4EC] dark:border-[#22314D]">
                  {(
                    [
                      ['balancete', 'Balancete'],
                      ['dre', 'DRE'],
                      ['balanco', 'Balanço Patrimonial'],
                      ['dfc', 'DFC'],
                    ] as const
                  ).map(([k, lbl]) => (
                    <button
                      key={k}
                      type="button"
                      data-testid={`accounting-report-tab-${k}`}
                      onClick={() => setReportKind(k)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer whitespace-nowrap ${
                        reportKind === k
                          ? 'bg-white dark:bg-[#111F36] text-[#0B1F40] dark:text-[#F1F3F8] shadow-xs'
                          : 'text-[#4B5A73] dark:text-[#B3BFD3] hover:text-[#0B1F40] dark:hover:text-[#F1F3F8]'
                      }`}
                    >
                      {lbl}
                    </button>
                  ))}
                </div>

                <select
                  aria-label="Demonstrações complementares"
                  data-testid="accounting-report-extra-select"
                  value={
                    reportKind === 'balanco_abertura' ||
                    reportKind === 'dmpl' ||
                    reportKind === 'notas'
                      ? reportKind
                      : ''
                  }
                  onChange={(e) => {
                    const val = e.target.value as '' | 'balanco_abertura' | 'dmpl' | 'notas';
                    if (val) setReportKind(val);
                  }}
                  className={`rounded-xl border px-2.5 py-1.5 text-xs font-bold cursor-pointer ${
                    reportKind === 'balanco_abertura' ||
                    reportKind === 'dmpl' ||
                    reportKind === 'notas'
                      ? 'border-[#0B1F40] dark:border-[#D4A437] bg-white dark:bg-[#111F36] text-[#0B1F40] dark:text-[#D4A437]'
                      : 'border-[#E0E4EC] dark:border-[#22314D] bg-[#F8FAFD] dark:bg-[#0D192D] text-[#4B5A73] dark:text-[#B3BFD3]'
                  }`}
                >
                  <option value="">Outras demonstrações...</option>
                  <option value="balanco_abertura">Balanço de Abertura</option>
                  <option value="dmpl">DMPL / DLPA</option>
                  <option value="notas">Notas Explicativas</option>
                </select>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <DocumentThemeSelect
                  value={docTheme}
                  onChange={setDocTheme}
                  ariaLabel="Modelo visual profissional do relatório contábil"
                  compact
                />

                {reportKind !== 'notas' && reportKind !== 'dfc' && reportKind !== 'dmpl' && (
                  <>
                    <button
                      type="button"
                      onClick={handleExportCsv}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F1F3F9] dark:bg-[#17263F] px-3 py-1.5 text-xs font-bold cursor-pointer whitespace-nowrap"
                    >
                      <Download className="h-3.5 w-3.5" />
                      Exportar CSV
                    </button>
                    <button
                      type="button"
                      onClick={handlePreviewPdf}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-[#0B1F40]/30 dark:border-[#D4A437]/40 bg-white dark:bg-[#0D192D] px-3 py-1.5 text-xs font-bold text-[#0B1F40] dark:text-[#D4A437] hover:bg-[#F4F6FA] dark:hover:bg-[#17263F] cursor-pointer whitespace-nowrap"
                    >
                      <Eye className="h-3.5 w-3.5" />
                      Visualizar / Imprimir PDF
                    </button>
                    <button
                      type="button"
                      onClick={handleExportPdf}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-[#0B1F40] dark:bg-[#D4A437] text-white dark:text-[#1A1305] px-3.5 py-1.5 text-xs font-bold cursor-pointer whitespace-nowrap"
                    >
                      <Download className="h-3.5 w-3.5" />
                      Baixar PDF Pronto
                    </button>
                  </>
                )}
              </div>
            </div>

            {/* Comparative mode selector for Balanço Patrimonial and DRE */}
            {(reportKind === 'balanco' || reportKind === 'dre') && (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F8FAFD] dark:bg-[#0D192D] px-3.5 py-2.5 text-xs">
                <div className="flex flex-wrap items-center gap-4">
                  <label className="inline-flex items-center gap-2 font-bold text-[#0B1F40] dark:text-[#F1F3F8] cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={comparativeMode}
                      onChange={(e) => setComparativeMode(e.target.checked)}
                      className="h-4 w-4 accent-[#0B1F40] dark:accent-[#D4A437]"
                    />
                    Modo Comparativo (2 Exercícios — ITG 1000 / NBC TG 1000)
                  </label>
                  {comparativeMode && (
                    <label className="inline-flex items-center gap-2 font-semibold text-[#4B5A73] dark:text-[#B3BFD3]">
                      <span>Data-base exercício anterior:</span>
                      <input
                        type="date"
                        aria-label="Data-base do exercício anterior"
                        value={priorCutoffDate}
                        onChange={(e) => setPriorCutoffDate(e.target.value)}
                        className="rounded-lg border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] px-2.5 py-1 text-xs font-mono-num text-[#0B1F40] dark:text-[#F1F3F8]"
                      />
                    </label>
                  )}
                </div>
                {comparativeMode && (
                  <span className="text-[11px] font-semibold text-[#8C6A12] dark:text-[#D4A437]">
                    Exibindo colunas Atual × Anterior × Var. % (na tela e no PDF)
                  </span>
                )}
              </div>
            )}

            {/* Print-ready PDF book options when viewing Balanço Patrimonial or Balanço de Abertura */}
            {(reportKind === 'balanco' || reportKind === 'balanco_abertura') && (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F8FAFD] dark:bg-[#0D192D] px-3.5 py-2.5 text-xs">
                <div className="flex flex-wrap items-center gap-4">
                  <label className="inline-flex items-center gap-2 font-semibold text-[#0B1F40] dark:text-[#F1F3F8] cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={includeTermsInPdf}
                      onChange={(e) => setIncludeTermsInPdf(e.target.checked)}
                      className="h-4 w-4 accent-[#0B1F40] dark:accent-[#D4A437]"
                    />
                    Incluir Termo de Abertura e Termo de Encerramento no PDF
                  </label>
                  {reportKind === 'balanco' && (
                    <>
                      <label className="inline-flex items-center gap-2 font-semibold text-[#0B1F40] dark:text-[#F1F3F8] cursor-pointer select-none">
                        <input
                          type="checkbox"
                          checked={includeDreInPdf}
                          onChange={(e) => setIncludeDreInPdf(e.target.checked)}
                          className="h-4 w-4 accent-[#0B1F40] dark:accent-[#D4A437]"
                        />
                        Anexar DRE no livro PDF
                      </label>
                      <label className="inline-flex items-center gap-2 font-semibold text-[#0B1F40] dark:text-[#F1F3F8] cursor-pointer select-none">
                        <input
                          type="checkbox"
                          checked={includeNotesInPdf}
                          onChange={(e) => setIncludeNotesInPdf(e.target.checked)}
                          className="h-4 w-4 accent-[#0B1F40] dark:accent-[#D4A437]"
                        />
                        Anexar Notas Explicativas no livro PDF
                      </label>
                    </>
                  )}
                </div>
                {pendingAutoSync.summary.total > 0 && (
                  <button
                    type="button"
                    onClick={() => handleSyncAutomaticPostings(false)}
                    className="inline-flex items-center gap-1 text-xs font-bold text-[#0E7A4F] dark:text-[#4CC38A] hover:underline cursor-pointer"
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    Integrar {pendingAutoSync.summary.total} lançamento(s) pendente(s) ao Balanço
                  </button>
                )}
              </div>
            )}

            {reportKind === 'balancete' && (
              <div className="space-y-2 overflow-x-auto">
                <div className="flex items-center justify-between text-xs text-[#4B5A73] dark:text-[#B3BFD3]">
                  <span>Movimentação analítica e sintética consolidada</span>
                  <StatusLabel
                    tone={trialBalance.balanced ? 'success' : 'danger'}
                    label={trialBalance.balanced ? 'Partidas equilibradas' : 'Diferença apurada'}
                    showCheck={trialBalance.balanced}
                  />
                </div>
                <table className="w-full text-xs border-collapse min-w-[720px]">
                  <thead>
                    <tr className="bg-[#F1F3F9] dark:bg-[#17263F] text-left font-bold uppercase tracking-wider text-[#4B5A73] dark:text-[#B3BFD3]">
                      <th className="px-3 py-2.5">Código</th>
                      <th className="px-3 py-2.5">Conta Contábil</th>
                      <th className="px-3 py-2.5 text-right">Débitos</th>
                      <th className="px-3 py-2.5 text-right">Créditos</th>
                      <th className="px-3 py-2.5 text-right">Saldo Devedor</th>
                      <th className="px-3 py-2.5 text-right">Saldo Credor</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E0E4EC] dark:divide-[#22314D]">
                    {trialBalance.rows.map((r) => (
                      <tr
                        key={r.accountId}
                        className={r.analitica ? '' : 'bg-[#F8FAFD] dark:bg-[#0D192D]/60 font-bold'}
                      >
                        <td className="px-3 py-2 font-mono-num">{r.codigo}</td>
                        <td className="px-3 py-2">{r.nome}</td>
                        <td className="px-3 py-2 text-right font-mono-num">{brl(r.debitos)}</td>
                        <td className="px-3 py-2 text-right font-mono-num">{brl(r.creditos)}</td>
                        <td className="px-3 py-2 text-right font-mono-num">
                          {r.saldoDevedor > 0 ? brl(r.saldoDevedor) : '—'}
                        </td>
                        <td className="px-3 py-2 text-right font-mono-num">
                          {r.saldoCredor > 0 ? brl(r.saldoCredor) : '—'}
                        </td>
                      </tr>
                    ))}
                    <tr className="bg-[#0B1F40] text-white font-extrabold">
                      <td className="px-3 py-2.5" colSpan={2}>
                        TOTAIS DAS CONTAS ANALÍTICAS
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono-num">
                        {brl(trialBalance.totalDebitos)}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono-num">
                        {brl(trialBalance.totalCreditos)}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono-num">
                        {brl(trialBalance.totalSaldoDevedor)}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono-num">
                        {brl(trialBalance.totalSaldoCredor)}
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
            )}

            {reportKind === 'balanco_abertura' && (
              <div className="space-y-4">
                <OpeningBalanceWizard
                  client={currentClient}
                  chartAccounts={chartAccounts}
                  existingOpeningEntry={existingOpeningEntry}
                  onSaveEntry={handleSaveOpeningBalance}
                  onNotify={onNotify}
                />

                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#4B5A73] dark:text-[#B3BFD3]">
                  <span>
                    {openingBalanceSheet.hasExplicitOpening
                      ? `Balanço de Abertura apurado em ${formatDate(openingBalanceSheet.openingDate || today)}`
                      : 'Nenhum lançamento de Balanço de Abertura registrado ainda — utilize o assistente acima.'}
                  </span>
                  <StatusLabel
                    tone={openingBalanceSheet.balanced ? 'success' : 'danger'}
                    label={
                      openingBalanceSheet.balanced
                        ? 'Balanço de Abertura equilibrado'
                        : 'Diferença patrimonial'
                    }
                    showCheck={openingBalanceSheet.balanced}
                  />
                </div>

                <ClassicAccountingStatementSheet
                  title="BALANÇO DE ABERTURA"
                  subtitle="Saldos Patrimoniais Iniciais · Padrão CFC"
                  companyName={currentClient.nome}
                  companyDoc={currentClient.doc}
                  periodLabel={
                    openingBalanceSheet.openingDate
                      ? formatDate(openingBalanceSheet.openingDate)
                      : periodLabel
                  }
                  rows={buildClassicBalanceSheetRows(openingBalanceSheet, chartAccounts)}
                  themeId={docTheme}
                  footerNote={
                    openingBalanceSheet.balanced
                      ? `EQUAÇÃO PATRIMONIAL DE ABERTURA EQUILIBRADA — ATIVO (${brl(openingBalanceSheet.totalAtivo)}) = PASSIVO + PL (${brl(openingBalanceSheet.totalPassivoEPl)})`
                      : `ATENÇÃO: DIFERENÇA PATRIMONIAL DE ABERTURA APURADA — ATIVO ${brl(openingBalanceSheet.totalAtivo)} × PASSIVO + PL ${brl(openingBalanceSheet.totalPassivoEPl)}`
                  }
                  footerNoteOk={openingBalanceSheet.balanced}
                  testId="classic-opening-balance-sheet"
                />

                <BalanceTermsEditor
                  client={currentClient}
                  provider={state.config.prest}
                  accountant={documentAccountant}
                  bookType="balanco_abertura"
                  savedTerms={state.balanceTermsByClient?.[currentClient.id]}
                  bookRegistry={activeBookRegistry}
                  onSaveTerms={handleSaveBookTerms}
                  onNotify={onNotify}
                />
              </div>
            )}

            {reportKind === 'dre' &&
              (comparativeMode && comparativeDre ? (
                <div className="overflow-x-auto rounded-xl border border-[#E0E4EC] dark:border-[#22314D]">
                  <table className="w-full text-xs border-collapse min-w-[680px]">
                    <thead>
                      <tr className="bg-[#0B1F40] text-white text-left font-bold uppercase tracking-wider">
                        <th className="px-3.5 py-2.5">Estrutura da DRE Comparativa</th>
                        <th className="px-3.5 py-2.5 text-right">{comparativeDre.currentLabel}</th>
                        <th className="px-3.5 py-2.5 text-right">{comparativeDre.priorLabel}</th>
                        <th className="px-3.5 py-2.5 text-right">Var. R$</th>
                        <th className="px-3.5 py-2.5 text-right">Var. %</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E0E4EC] dark:divide-[#22314D]">
                      {comparativeDre.rows.map((row) => (
                        <tr
                          key={row.key}
                          className={
                            row.isSubtotal
                              ? 'bg-[#F8FAFD] dark:bg-[#0D192D] font-extrabold'
                              : 'hover:bg-[#F8FAFD]/60 dark:hover:bg-[#17263F]/40'
                          }
                        >
                          <td
                            className={`px-3.5 py-2 ${
                              row.codigo ? 'pl-7 text-[#4B5A73] dark:text-[#B3BFD3]' : ''
                            }`}
                          >
                            {row.codigo ? `${row.codigo} — ${row.label}` : row.label}
                          </td>
                          <td
                            className={`px-3.5 py-2 text-right font-mono-num font-bold ${
                              row.valorAtual < 0 ? 'text-[#B03A2E] dark:text-[#F07B6E]' : ''
                            }`}
                          >
                            {brl(row.valorAtual)}
                          </td>
                          <td className="px-3.5 py-2 text-right font-mono-num text-[#4B5A73] dark:text-[#B3BFD3]">
                            {brl(row.valorAnterior)}
                          </td>
                          <td className="px-3.5 py-2 text-right font-mono-num">
                            {row.variacaoAbsoluta >= 0 ? '+' : ''}
                            {brl(row.variacaoAbsoluta)}
                          </td>
                          <td className="px-3.5 py-2 text-right font-mono-num font-bold">
                            {row.variacaoPct === null
                              ? '—'
                              : `${row.variacaoPct >= 0 ? '+' : ''}${row.variacaoPct.toFixed(1).replace('.', ',')}%`}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <ClassicAccountingStatementSheet
                  title="DEMONSTRAÇÃO DO RESULTADO DO EXERCÍCIO (DRE)"
                  subtitle="Regime de Competência · Padrão Contábil CFC / NBC TG 1000"
                  companyName={currentClient.nome}
                  companyDoc={currentClient.doc}
                  periodLabel={periodLabel}
                  rows={buildClassicDreRows(accountingDre, chartAccounts)}
                  themeId={docTheme}
                  footerNote={`RESULTADO LÍQUIDO DO PERÍODO: ${brl(accountingDre.lucroLiquido)} · RECEITA LÍQUIDA: ${brl(accountingDre.receitaLiquida)}`}
                  footerNoteOk={accountingDre.lucroLiquido >= 0}
                  testId="classic-dre-sheet"
                />
              ))}

            {reportKind === 'balanco' && (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#4B5A73] dark:text-[#B3BFD3]">
                  <span>Equação fundamental: Ativo = Passivo + Patrimônio Líquido</span>
                  <StatusLabel
                    tone={balanceSheet.balanced ? 'success' : 'danger'}
                    label={
                      balanceSheet.balanced
                        ? 'Balanço Patrimonial fechado'
                        : 'Diferença patrimonial'
                    }
                    showCheck={balanceSheet.balanced}
                  />
                </div>

                {comparativeMode && comparativeBalanceSheet ? (
                  <div className="overflow-x-auto rounded-xl border border-[#E0E4EC] dark:border-[#22314D]">
                    <table className="w-full text-xs border-collapse min-w-[700px]">
                      <thead>
                        <tr className="bg-[#0B1F40] text-white text-left font-bold uppercase tracking-wider">
                          <th className="px-3.5 py-2.5">Conta Patrimonial (Comparativo)</th>
                          <th className="px-3.5 py-2.5 text-right">{comparativeBalanceSheet.currentLabel}</th>
                          <th className="px-3.5 py-2.5 text-right">{comparativeBalanceSheet.priorLabel}</th>
                          <th className="px-3.5 py-2.5 text-right">Var. R$</th>
                          <th className="px-3.5 py-2.5 text-right">Var. %</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#E0E4EC] dark:divide-[#22314D]">
                        {(
                          [
                            ['1.1 ATIVO CIRCULANTE', comparativeBalanceSheet.ativoCirculante],
                            ['1.2 ATIVO NÃO CIRCULANTE', comparativeBalanceSheet.ativoNaoCirculante],
                          ] as const
                        )
                          .filter(([, rows]) => rows.length > 0)
                          .map(([grpTitle, rows]) => (
                          <Fragment key={grpTitle}>
                            <tr className="bg-[#F8FAFD] dark:bg-[#0D192D] font-extrabold text-[11px] uppercase tracking-wider text-[#4B5A73] dark:text-[#B3BFD3]">
                              <td className="px-3.5 py-1.5" colSpan={5}>{grpTitle}</td>
                            </tr>
                            {rows.map((it) => (
                              <tr key={`a-${it.codigo}`}>
                                <td className="px-3.5 py-2">
                                  <strong className="font-mono-num mr-2">{it.codigo}</strong>
                                  {it.nome}
                                </td>
                                <td className="px-3.5 py-2 text-right font-mono-num font-bold">{brl(it.valorAtual)}</td>
                                <td className="px-3.5 py-2 text-right font-mono-num text-[#4B5A73] dark:text-[#B3BFD3]">{brl(it.valorAnterior)}</td>
                                <td className="px-3.5 py-2 text-right font-mono-num">{it.variacaoAbsoluta >= 0 ? '+' : ''}{brl(it.variacaoAbsoluta)}</td>
                                <td className="px-3.5 py-2 text-right font-mono-num font-bold">
                                  {it.variacaoPct === null ? '—' : `${it.variacaoPct >= 0 ? '+' : ''}${it.variacaoPct.toFixed(1).replace('.', ',')}%`}
                                </td>
                              </tr>
                            ))}
                          </Fragment>
                        ))}
                        <tr className="bg-[#0B1F40]/90 text-white font-extrabold">
                          <td className="px-3.5 py-2.5">TOTAL DO ATIVO</td>
                          <td className="px-3.5 py-2.5 text-right font-mono-num">{brl(comparativeBalanceSheet.atual.totalAtivo)}</td>
                          <td className="px-3.5 py-2.5 text-right font-mono-num">{brl(comparativeBalanceSheet.anterior.totalAtivo)}</td>
                          <td className="px-3.5 py-2.5 text-right font-mono-num">
                            {comparativeBalanceSheet.variacaoTotalAtivo >= 0 ? '+' : ''}
                            {brl(comparativeBalanceSheet.variacaoTotalAtivo)}
                          </td>
                          <td className="px-3.5 py-2.5 text-right font-mono-num">
                            {comparativeBalanceSheet.variacaoTotalAtivoPct === null
                              ? '—'
                              : `${comparativeBalanceSheet.variacaoTotalAtivoPct >= 0 ? '+' : ''}${comparativeBalanceSheet.variacaoTotalAtivoPct.toFixed(1).replace('.', ',')}%`}
                          </td>
                        </tr>
                        {(
                          [
                            ['2.1 PASSIVO CIRCULANTE', comparativeBalanceSheet.passivoCirculante],
                            ['2.2 PASSIVO NÃO CIRCULANTE', comparativeBalanceSheet.passivoNaoCirculante],
                            ['2.3 PATRIMÔNIO LÍQUIDO', comparativeBalanceSheet.patrimonioLiquido],
                          ] as const
                        )
                          .filter(([, rows]) => rows.length > 0)
                          .map(([grpTitle, rows]) => (
                          <Fragment key={grpTitle}>
                            <tr className="bg-[#F8FAFD] dark:bg-[#0D192D] font-extrabold text-[11px] uppercase tracking-wider text-[#4B5A73] dark:text-[#B3BFD3]">
                              <td className="px-3.5 py-1.5" colSpan={5}>{grpTitle}</td>
                            </tr>
                            {rows.map((it) => (
                              <tr key={`p-${it.codigo}`}>
                                <td className="px-3.5 py-2">
                                  <strong className="font-mono-num mr-2">{it.codigo}</strong>
                                  {it.nome}
                                </td>
                                <td className="px-3.5 py-2 text-right font-mono-num font-bold">{brl(it.valorAtual)}</td>
                                <td className="px-3.5 py-2 text-right font-mono-num text-[#4B5A73] dark:text-[#B3BFD3]">{brl(it.valorAnterior)}</td>
                                <td className="px-3.5 py-2 text-right font-mono-num">{it.variacaoAbsoluta >= 0 ? '+' : ''}{brl(it.variacaoAbsoluta)}</td>
                                <td className="px-3.5 py-2 text-right font-mono-num font-bold">
                                  {it.variacaoPct === null ? '—' : `${it.variacaoPct >= 0 ? '+' : ''}${it.variacaoPct.toFixed(1).replace('.', ',')}%`}
                                </td>
                              </tr>
                            ))}
                          </Fragment>
                        ))}
                        <tr className="bg-[#0B1F40]/90 text-white font-extrabold">
                          <td className="px-3.5 py-2.5">TOTAL DO PASSIVO + PATRIMÔNIO LÍQUIDO</td>
                          <td className="px-3.5 py-2.5 text-right font-mono-num">{brl(comparativeBalanceSheet.atual.totalPassivoEPl)}</td>
                          <td className="px-3.5 py-2.5 text-right font-mono-num">{brl(comparativeBalanceSheet.anterior.totalPassivoEPl)}</td>
                          <td className="px-3.5 py-2.5 text-right font-mono-num">
                            {comparativeBalanceSheet.variacaoTotalPassivoEPl >= 0 ? '+' : ''}
                            {brl(comparativeBalanceSheet.variacaoTotalPassivoEPl)}
                          </td>
                          <td className="px-3.5 py-2.5 text-right font-mono-num">
                            {comparativeBalanceSheet.variacaoTotalPassivoEPlPct === null
                              ? '—'
                              : `${comparativeBalanceSheet.variacaoTotalPassivoEPlPct >= 0 ? '+' : ''}${comparativeBalanceSheet.variacaoTotalPassivoEPlPct.toFixed(1).replace('.', ',')}%`}
                          </td>
                        </tr>
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <ClassicAccountingStatementSheet
                    title="BALANÇO PATRIMONIAL"
                    subtitle="Demonstração Patrimonial · Padrão Contábil CFC / NBC TG 1000"
                    companyName={currentClient.nome}
                    companyDoc={currentClient.doc}
                    periodLabel={periodLabel}
                    rows={buildClassicBalanceSheetRows(balanceSheet, chartAccounts)}
                    themeId={docTheme}
                    footerNote={
                      balanceSheet.balanced
                        ? `EQUAÇÃO PATRIMONIAL FECHADA — ATIVO (${brl(balanceSheet.totalAtivo)}) = PASSIVO + PATRIMÔNIO LÍQUIDO (${brl(balanceSheet.totalPassivoEPl)})`
                        : `ATENÇÃO: DIFERENÇA PATRIMONIAL APURADA — ATIVO ${brl(balanceSheet.totalAtivo)} × PASSIVO + PL ${brl(balanceSheet.totalPassivoEPl)}`
                    }
                    footerNoteOk={balanceSheet.balanced}
                    testId="classic-accounting-sheet"
                  />
                )}

                <BalanceTermsEditor
                  client={currentClient}
                  provider={state.config.prest}
                  accountant={documentAccountant}
                  bookType="balanco"
                  savedTerms={state.balanceTermsByClient?.[currentClient.id]}
                  bookRegistry={activeBookRegistry}
                  onSaveTerms={handleSaveBookTerms}
                  onNotify={onNotify}
                />
              </div>
            )}

            {reportKind === 'dfc' && currentClient && (
              <AdvancedStatementsWorkspace
                mode="dfc"
                state={state}
                client={currentClient}
                periodStart={periodStart}
                periodEnd={periodEnd}
                periodLabel={periodLabel}
                accountant={documentAccountant}
                terms={activeBookTerms}
                themeId={docTheme}
                onPreviewFile={onPreviewFile}
                onNotify={onNotify}
              />
            )}

            {reportKind === 'dmpl' && currentClient && (
              <AdvancedStatementsWorkspace
                mode="dmpl"
                state={state}
                client={currentClient}
                periodStart={periodStart}
                periodEnd={periodEnd}
                periodLabel={periodLabel}
                accountant={documentAccountant}
                terms={activeBookTerms}
                themeId={docTheme}
                onPreviewFile={onPreviewFile}
                onNotify={onNotify}
              />
            )}

            {reportKind === 'notas' && (
              <ExplanatoryNotesEditor
                client={currentClient}
                provider={state.config.prest}
                accountant={documentAccountant}
                periodLabel={periodLabel}
                balanceSheet={balanceSheet}
                dre={accountingDre}
                savedNotes={state.explanatoryNotesByClient?.[currentClient.id]}
                terms={activeBookTerms}
                onSaveNotes={handleSaveExplanatoryNotes}
                onPreviewFile={onPreviewFile}
                onNotify={onNotify}
              />
            )}
          </section>
        )}

      {/* PRIMARY TAB 3: LIVROS & ENCERRAMENTO (3 clean sections: Encerramento Automático, Livros Oficiais, SPED) */}
      {primaryTab === 'livros_encerramento' && currentClient && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="inline-flex flex-wrap items-center gap-0.5 rounded-xl bg-[#F1F3F9] dark:bg-[#17263F] p-1 border border-[#E0E4EC] dark:border-[#22314D]">
              {(
                [
                  ['encerramento', 'Encerramento'],
                  ['diario', 'Livros Oficiais'],
                  ['sped', 'SPED ECD / ECF'],
                ] as const
              ).map(([id, label]) => {
                const isBookTab =
                  id === 'diario' &&
                  (closingBooksSection === 'diario' || closingBooksSection === 'razao');
                const active = isBookTab || closingBooksSection === id;
                return (
                  <button
                    key={id}
                    type="button"
                    data-testid={`accounting-closing-sub-${id}`}
                    onClick={() => setClosingBooksSection(id)}
                    className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer whitespace-nowrap ${
                      active
                        ? 'bg-white dark:bg-[#111F36] text-[#0B1F40] dark:text-[#F1F3F8] shadow-xs'
                        : 'text-[#4B5A73] dark:text-[#B3BFD3] hover:text-[#0B1F40] dark:hover:text-[#F1F3F8]'
                    }`}
                  >
                    {label}
                  </button>
                );
              })}
            </div>

            {(closingBooksSection === 'diario' || closingBooksSection === 'razao') && (
              <div className="inline-flex items-center gap-0.5 rounded-lg bg-[#F1F3F9] dark:bg-[#17263F] p-0.5 border border-[#E0E4EC] dark:border-[#22314D] text-xs">
                <button
                  type="button"
                  data-testid="accounting-books-toggle-diario"
                  onClick={() => setClosingBooksSection('diario')}
                  className={`px-2.5 py-1 rounded-md font-bold transition cursor-pointer whitespace-nowrap ${
                    closingBooksSection === 'diario'
                      ? 'bg-white dark:bg-[#111F36] text-[#0B1F40] dark:text-[#F1F3F8] shadow-xs'
                      : 'text-[#4B5A73] dark:text-[#B3BFD3] hover:text-[#0B1F40] dark:hover:text-[#F1F3F8]'
                  }`}
                >
                  Livro Diário
                </button>
                <button
                  type="button"
                  data-testid="accounting-books-toggle-razao"
                  onClick={() => setClosingBooksSection('razao')}
                  className={`px-2.5 py-1 rounded-md font-bold transition cursor-pointer whitespace-nowrap ${
                    closingBooksSection === 'razao'
                      ? 'bg-white dark:bg-[#111F36] text-[#0B1F40] dark:text-[#F1F3F8] shadow-xs'
                      : 'text-[#4B5A73] dark:text-[#B3BFD3] hover:text-[#0B1F40] dark:hover:text-[#F1F3F8]'
                  }`}
                >
                  Livro Razão
                </button>
              </div>
            )}
          </div>

          <AccountingBooksWorkspace
            state={state}
            client={currentClient}
            chartAccounts={chartAccounts}
            periodStart={periodStart}
            periodEnd={periodEnd}
            periodLabel={periodLabel}
            accountant={documentAccountant}
            terms={activeBookTerms}
            onUpdateState={onUpdateState}
            onPreviewFile={onPreviewFile}
            onNotify={onNotify}
            controlledSection={closingBooksSection}
            hideInternalTabs
            pendingAutoSyncCount={pendingAutoSync.summary.total}
            isTrialBalanced={Boolean(trialBalance?.balanced ?? true)}
            entriesCount={clientJournalEntries.length}
            onSyncPendingPostings={() => handleSyncAutomaticPostings(true)}
          />
        </div>
      )}

      {/* MODAL: NOVO / EDITAR LANÇAMENTO POR PARTIDAS DOBRADAS */}
      <Modal
        open={jeModalOpen}
        title={
          editingEntryId
            ? `Editar Lançamento Contábil nº ${jeNumero} — ${currentClient.nome}`
            : `Novo Lançamento Contábil — ${currentClient.nome}`
        }
        onClose={() => {
          setJeModalOpen(false);
          setEditingEntryId(null);
        }}
        maxWidthClass="max-w-2xl"
      >
        <form onSubmit={handleSaveJournalEntry} className="space-y-4">
          {!editingEntryId && (
            <div className="flex flex-wrap items-center gap-1.5 text-xs">
              <span className="text-[11px] font-bold text-[#4B5A73] dark:text-[#B3BFD3] mr-1">
                Modelos rápidos:
              </span>
              {(
                [
                  ['receita', 'Receita'],
                  ['despesa', 'Despesa'],
                  ['capital', 'Capital'],
                  ['abertura', 'Abertura'],
                ] as const
              ).map(([tpl, lbl]) => (
                <button
                  key={tpl}
                  type="button"
                  onClick={() => openNewJournalModal(tpl)}
                  className="rounded-lg border border-[#E0E4EC] dark:border-[#22314D] bg-[#F8FAFD] dark:bg-[#0D192D] px-2.5 py-1 text-[11px] font-bold hover:bg-[#F1F3F9] dark:hover:bg-[#17263F] cursor-pointer whitespace-nowrap"
                >
                  {lbl}
                </button>
              ))}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#D4A437]/30 bg-[#FAFBFD] dark:bg-[#0D1A2E] px-3 py-2">
            <p className="text-[11px] font-semibold text-[#4B5A73] dark:text-[#B3BFD3]">
              Dite débito, crédito, valor, data e histórico para montar a partida dobrada automaticamente.
            </p>
            <VoiceFormButton
              context={jeVoiceContext}
              onApplyValues={handleApplyJeVoice}
              sessionKey={editingEntryId || 'novo-lancamento-contabil'}
              compact
              onNotify={onNotify}
              exampleHint="Lance hoje um débito em Banco e crédito em Receita de Serviços no valor de cinco mil reais referente a honorários do mês."
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
            <label className="text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
              Nº Lançamento
              <input
                value={jeNumero}
                onChange={(e) => setJeNumero(e.target.value)}
                placeholder="0001"
                className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-mono-num"
              />
            </label>
            <label className="text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
              Data *
              <input
                type="date"
                required
                value={jeData}
                onChange={(e) => setJeData(e.target.value)}
                className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal"
              />
            </label>
            <label className="text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
              Origem / Tipo
              <select
                value={jeOrigem}
                onChange={(e) => setJeOrigem(e.target.value as JournalEntryOrigin)}
                className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-2.5 py-2 text-xs font-bold"
              >
                {Object.entries(JOURNAL_ORIGIN_LABELS).map(([k, lbl]) => (
                  <option key={k} value={k}>
                    {lbl}
                  </option>
                ))}
              </select>
            </label>
            <label className="text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
              Doc. referência
              <input
                value={jeDocRef}
                onChange={(e) => setJeDocRef(e.target.value)}
                placeholder="Ex.: NF-1045"
                className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal"
              />
            </label>
          </div>

          <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
            Histórico do lançamento *
            <input
              required
              value={jeHist}
              onChange={(e) => setJeHist(e.target.value)}
              placeholder="Descrição clara do fato contábil..."
              className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal"
            />
          </label>

          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-extrabold uppercase tracking-wider text-[#4B5A73] dark:text-[#B3BFD3]">
                Partidas (Débito / Crédito)
              </span>
              <div className="flex items-center gap-3">
                {!draftValidation.valid && draftValidation.diferenca > 0 && (
                  <button
                    type="button"
                    onClick={handleAutoBalanceDraft}
                    className="inline-flex items-center gap-1 text-xs font-bold text-[#0E7A4F] dark:text-[#4CC38A] hover:underline cursor-pointer"
                  >
                    <Scale className="h-3.5 w-3.5" />
                    Auto-equilibrar ({brl(draftValidation.diferenca)})
                  </button>
                )}
                <button
                  type="button"
                  onClick={() =>
                    setJeLines((prev) => [
                      ...prev,
                      { id: uid(), accountId: analyticAccounts[0]?.id || '', tipo: 'D', valor: '' },
                    ])
                  }
                  className="inline-flex items-center gap-1 text-xs font-bold text-[#8C6A12] dark:text-[#D4A437] hover:underline cursor-pointer"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Adicionar linha
                </button>
              </div>
            </div>

            <div className="space-y-2">
              {jeLines.map((line, idx) => (
                <div key={line.id} className="grid grid-cols-12 gap-2 items-center">
                  <select
                    aria-label={`Natureza linha ${idx + 1}`}
                    value={line.tipo}
                    onChange={(e) =>
                      setJeLines((prev) =>
                        prev.map((x) =>
                          x.id === line.id ? { ...x, tipo: e.target.value as JournalLineType } : x,
                        ),
                      )
                    }
                    className="col-span-2 rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-2 py-2 text-xs font-extrabold"
                  >
                    <option value="D">D — Déb.</option>
                    <option value="C">C — Créd.</option>
                  </select>
                  <select
                    aria-label={`Conta linha ${idx + 1}`}
                    value={line.accountId}
                    onChange={(e) =>
                      setJeLines((prev) =>
                        prev.map((x) =>
                          x.id === line.id ? { ...x, accountId: e.target.value } : x,
                        ),
                      )
                    }
                    className="col-span-6 rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-2.5 py-2 text-xs"
                  >
                    {analyticAccounts.map((acc) => (
                      <option key={acc.id} value={acc.id}>
                        {acc.codigo} — {acc.nome}
                      </option>
                    ))}
                  </select>
                  <input
                    type="number"
                    step="0.01"
                    min="0.01"
                    required
                    aria-label={`Valor linha ${idx + 1}`}
                    placeholder="0,00"
                    value={line.valor}
                    onChange={(e) => {
                      const nextVal = e.target.value;
                      setJeLines((prev) => {
                        const updated = prev.map((x) =>
                          x.id === line.id ? { ...x, valor: nextVal } : x,
                        );
                        // Smart auto-sync when creating a simple 2-line opposite-side entry
                        if (
                          !editingEntryId &&
                          updated.length === 2 &&
                          idx === 0 &&
                          updated[0].tipo !== updated[1].tipo
                        ) {
                          updated[1] = { ...updated[1], valor: nextVal };
                        }
                        return updated;
                      });
                    }}
                    className="col-span-3 rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-2.5 py-2 text-xs font-mono-num text-right"
                  />
                  <button
                    type="button"
                    disabled={jeLines.length <= 2}
                    onClick={() => setJeLines((prev) => prev.filter((x) => x.id !== line.id))}
                    className="col-span-1 p-1.5 rounded-lg text-[#B03A2E] disabled:opacity-30 cursor-pointer"
                    title="Remover linha"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>
          </div>

          {/* Live Double-Entry Lock Indicator */}
          <div
            className={`rounded-xl border p-3 text-xs space-y-1 ${
              draftValidation.valid
                ? 'border-[#0E7A4F]/40 bg-[#0E7A4F]/10 text-[#0E7A4F] dark:text-[#4CC38A]'
                : 'border-[#B03A2E]/40 bg-[#B03A2E]/10 text-[#B03A2E] dark:text-[#F07B6E]'
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2 font-extrabold font-mono-num">
              <span>Débitos: {brl(draftValidation.totalDebitos)}</span>
              <span>Créditos: {brl(draftValidation.totalCreditos)}</span>
              <span>Diferença: {brl(draftValidation.diferenca)}</span>
            </div>
            <div className="flex items-center gap-1.5 font-semibold">
              {draftValidation.valid ? (
                <>
                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                  <span>Trava contábil satisfeita (Total Débitos = Total Créditos).</span>
                </>
              ) : (
                <>
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                  <span>{draftValidation.errors[0]}</span>
                </>
              )}
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={() => {
                setJeModalOpen(false);
                setEditingEntryId(null);
              }}
              className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] px-4 py-2 text-sm font-bold cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={!draftValidation.valid}
              className="rounded-xl bg-[#0B1F40] dark:bg-[#D4A437] text-white dark:text-[#1A1305] px-4 py-2 text-sm font-bold cursor-pointer disabled:opacity-40"
            >
              {editingEntryId ? 'Salvar alterações' : 'Registrar lançamento'}
            </button>
          </div>
        </form>
      </Modal>

      {/* MODAL: NOVA / EDITAR CONTA NO PLANO DE CONTAS */}
      <Modal
        open={accModalOpen}
        title={
          editingAccount
            ? `Editar Conta Contábil — ${editingAccount.codigo}`
            : 'Adicionar Conta ao Plano de Contas'
        }
        onClose={() => {
          setAccModalOpen(false);
          setEditingAccount(null);
        }}
      >
        <form onSubmit={handleSaveChartAccount} className="space-y-3.5">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
              Código estruturado *
              <input
                required
                value={accCode}
                onChange={(e) => setAccCode(e.target.value)}
                placeholder="Ex.: 5.2.01.05"
                className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-mono-num"
              />
            </label>
            <label className="text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
              Grupo *
              <select
                value={accGroup}
                onChange={(e) => {
                  const g = e.target.value as AccountGroup;
                  setAccGroup(g);
                  setAccNature(DEFAULT_ACCOUNT_NATURE_BY_GROUP[g]);
                }}
                className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm"
              >
                {Object.entries(ACCOUNT_GROUP_LABELS).map(([k, lbl]) => (
                  <option key={k} value={k}>
                    {lbl}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
            Nome da conta contábil *
            <input
              required
              value={accName}
              onChange={(e) => setAccName(e.target.value)}
              placeholder="Ex.: Despesas com Viagens e Transporte"
              className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm"
            />
          </label>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
              Natureza do saldo
              <select
                value={accNature}
                onChange={(e) => setAccNature(e.target.value as AccountNature)}
                className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm"
              >
                <option value="devedora">Devedora</option>
                <option value="credora">Credora</option>
              </select>
            </label>
            <label className="flex items-center gap-2 text-xs font-semibold pt-6 cursor-pointer">
              <input
                type="checkbox"
                checked={accAnalytic}
                onChange={(e) => setAccAnalytic(e.target.checked)}
                className="h-4 w-4 accent-[#0B1F40]"
              />
              <span>Conta analítica (aceita lançamentos)</span>
            </label>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => {
                setAccModalOpen(false);
                setEditingAccount(null);
              }}
              className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] px-4 py-2 text-sm font-bold cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              className="rounded-xl bg-[#0B1F40] dark:bg-[#D4A437] text-white dark:text-[#1A1305] px-4 py-2 text-sm font-bold cursor-pointer"
            >
              {editingAccount ? 'Salvar conta' : 'Adicionar conta'}
            </button>
          </div>
        </form>
      </Modal>

      <ConfirmDeleteModal
        open={Boolean(deleteEntryTarget)}
        description={
          deleteEntryTarget
            ? `Excluir lançamento contábil nº ${deleteEntryTarget.numero} (${deleteEntryTarget.historico})?`
            : undefined
        }
        onConfirm={() => {
          if (!deleteEntryTarget) return;
          if (isAccountingDateLocked(activeLockDate, deleteEntryTarget.data)) {
            setDeleteEntryTarget(null);
            onNotify(
              `Exclusão bloqueada: lançamento de ${formatDate(deleteEntryTarget.data)} pertence ao período travado até ${formatDate(activeLockDate)}.`,
            );
            return;
          }
          onUpdateState(
            (prev) => ({
              ...prev,
              journalEntries: (prev.journalEntries || []).filter(
                (j) => j.id !== deleteEntryTarget.id,
              ),
            }),
            `Excluiu lançamento contábil nº ${deleteEntryTarget.numero}`,
          );
          setDeleteEntryTarget(null);
          onNotify('Lançamento contábil excluído.', true);
        }}
        onCancel={() => setDeleteEntryTarget(null)}
      />

      <Modal
        open={Boolean(reversalTarget)}
        onClose={() => setReversalTarget(null)}
        title={`Estorno Formal de Lançamento — Nº ${reversalTarget?.numero || ''}`}
      >
        {reversalTarget && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const res = buildReversalJournalEntry(reversalTarget, {
                usuario: effectiveActorName,
                justificativa: reversalReason,
                dataEstorno: today,
              });
              if (!res.ok) {
                onNotify(res.error);
                return;
              }
              const seqNum = String(
                (state.journalEntries || []).filter((j) => j.cli === reversalTarget.cli).length + 1,
              ).padStart(4, '0');
              const numberedReversal = { ...res.reversal, numero: seqNum };

              onUpdateState(
                (prev) => {
                  const nextIntakes = reversalTarget.intakeId
                    ? (prev.accountingIntakes || []).map((intake) => {
                        if (intake.id !== reversalTarget.intakeId) return intake;
                        const tr = transitionAccountingIntake(intake, {
                          toStatus: 'corrigida_estornada',
                          usuario: effectiveActorName,
                          papel: 'contador',
                          acao: `Lançamento estornado formalmente (Estorno nº ${seqNum})`,
                          reversalJournalEntryId: numberedReversal.id,
                          justificativaCorrecao: reversalReason.trim(),
                          observacao: reversalReason.trim(),
                        });
                        return tr.ok ? tr.record : intake;
                      })
                    : prev.accountingIntakes || [];

                  return {
                    ...prev,
                    journalEntries: [
                      numberedReversal,
                      ...(prev.journalEntries || []).map((j) =>
                        j.id === reversalTarget.id ? res.updatedOriginal : j,
                      ),
                    ],
                    accountingIntakes: nextIntakes,
                  };
                },
                `Estornou lançamento contábil nº ${reversalTarget.numero} (Motivo: ${reversalReason.trim()})`,
              );
              setReversalTarget(null);
              setReversalReason('');
              onNotify(
                'Estorno formal registrado! Lançamento original preservado com rastreabilidade completa.',
                true,
              );
            }}
            className="space-y-3"
          >
            <p className="text-xs text-[#5B6B85] dark:text-[#9BB0CC]">
              Conforme a ITG 2000 (R1), lançamentos contabilizados não são apagados. O sistema gerará um lançamento inverso (Débito ↔ Crédito) vinculado ao original.
            </p>
            <div className="rounded-lg bg-[#F8FAFD] dark:bg-[#0A1424] border border-[#E0E4EC] dark:border-[#22314D] p-2.5 text-xs">
              <div className="font-bold text-[#0B1F40] dark:text-white">
                Original: {reversalTarget.historico}
              </div>
              <div className="text-[11px] text-[#64748B] mt-0.5">
                Data: {formatDate(reversalTarget.data)} · Doc.: {reversalTarget.documentoRef || '—'}
              </div>
            </div>
            <label className="block text-xs font-bold text-[#334155] dark:text-[#C5D2E6]">
              Justificativa obrigatória do estorno *
              <textarea
                rows={3}
                value={reversalReason}
                onChange={(e) => setReversalReason(e.target.value)}
                data-testid="reversal-reason-input"
                placeholder="Ex.: Lançamento em duplicidade / alteração de classificação contábil..."
                className="mt-1 w-full rounded-lg border border-[#D8E0EC] dark:border-[#243656] bg-[#F8FAFD] dark:bg-[#0A1424] px-3 py-2 text-xs"
              />
            </label>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setReversalTarget(null)}
                className="rounded-lg border border-[#D8E0EC] dark:border-[#243656] px-3 py-1.5 text-xs font-bold cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                data-testid="confirm-reversal-submit"
                className="rounded-lg bg-amber-600 hover:bg-amber-700 text-white px-4 py-1.5 text-xs font-extrabold cursor-pointer"
              >
                Confirmar Estorno Formal
              </button>
            </div>
          </form>
        )}
      </Modal>

      {/* MODAL: PLANO DE CONTAS ESTRUTURADO (Acesso sob demanda sem poluir abas) */}
      <Modal
        open={chartModalOpen}
        title={`Plano de Contas Estruturado (${chartAccounts.length} contas)`}
        onClose={() => setChartModalOpen(false)}
        maxWidthClass="max-w-5xl"
      >
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="search"
                value={accSearch}
                onChange={(e) => setAccSearch(e.target.value)}
                placeholder="Buscar código ou conta..."
                className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-1.5 text-xs"
              />
              <select
                value={accGroupFilter}
                onChange={(e) => setAccGroupFilter(e.target.value as '' | AccountGroup)}
                aria-label="Filtrar grupo contábil"
                className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-1.5 text-xs font-semibold"
              >
                <option value="">Todos os grupos</option>
                {Object.entries(ACCOUNT_GROUP_LABELS).map(([k, lbl]) => (
                  <option key={k} value={k}>
                    {lbl}
                  </option>
                ))}
              </select>
            </div>
            <button
              type="button"
              onClick={openNewChartAccountModal}
              className="inline-flex items-center gap-1 rounded-xl bg-[#0B1F40] dark:bg-[#D4A437] text-white dark:text-[#1A1305] px-3 py-1.5 text-xs font-bold cursor-pointer whitespace-nowrap"
            >
              <Plus className="h-3.5 w-3.5" />
              Nova conta
            </button>
          </div>

          <div className="overflow-auto max-h-[60vh] rounded-xl border border-[#E0E4EC] dark:border-[#22314D]">
            <table className="w-full text-xs border-collapse min-w-[680px]">
              <thead>
                <tr className="bg-[#F1F3F9] dark:bg-[#17263F] text-left font-bold uppercase tracking-wider text-[#4B5A73] dark:text-[#B3BFD3]">
                  <th className="px-4 py-2.5">Código</th>
                  <th className="px-4 py-2.5">Descrição da Conta</th>
                  <th className="px-4 py-2.5">Grupo</th>
                  <th className="px-4 py-2.5">Natureza</th>
                  <th className="px-4 py-2.5">Classificação</th>
                  <th className="px-4 py-2.5 text-right">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E0E4EC] dark:divide-[#22314D]">
                {filteredChart.map((acc) => {
                  const depth = acc.codigo.split('.').length - 1;
                  const isCustom = acc.cli !== '__default__';
                  return (
                    <tr
                      key={acc.id}
                      className={
                        acc.analitica
                          ? 'hover:bg-[#F8FAFD] dark:hover:bg-[#17263F]/40'
                          : 'bg-[#F8FAFD] dark:bg-[#0D192D]/60 font-bold'
                      }
                    >
                      <td className="px-4 py-2 font-mono-num whitespace-nowrap">{acc.codigo}</td>
                      <td className="px-4 py-2" style={{ paddingLeft: `${16 + depth * 12}px` }}>
                        {acc.nome}
                      </td>
                      <td className="px-4 py-2 text-[#4B5A73] dark:text-[#B3BFD3]">
                        {ACCOUNT_GROUP_LABELS[acc.grupo]}
                      </td>
                      <td className="px-4 py-2 capitalize">{acc.natureza}</td>
                      <td className="px-4 py-2">
                        {acc.analitica ? 'Analítica' : 'Sintética'}
                      </td>
                      <td className="px-4 py-2 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => openEditChartAccountModal(acc)}
                            title="Editar conta"
                            aria-label={`Editar conta ${acc.codigo}`}
                            className="p-1.5 rounded-lg border border-[#E0E4EC] dark:border-[#22314D] text-[#0B1F40] dark:text-[#D4A437] hover:bg-[#F1F3F9] dark:hover:bg-[#17263F] cursor-pointer"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </button>
                          {canDelete && isCustom && (
                            <button
                              type="button"
                              onClick={() => setDeleteAccountTarget(acc)}
                              title="Excluir conta personalizada"
                              aria-label={`Excluir conta ${acc.codigo}`}
                              className="p-1.5 rounded-lg text-[#B03A2E] dark:text-[#F07B6E] hover:bg-[#FEF2F2] dark:hover:bg-[#2A1B22] cursor-pointer"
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
        </div>
      </Modal>

      <ConfirmDeleteModal
        open={Boolean(deleteAccountTarget)}
        description={
          deleteAccountTarget
            ? `Excluir conta personalizada ${deleteAccountTarget.codigo} — ${deleteAccountTarget.nome}?`
            : undefined
        }
        onConfirm={() => {
          if (!deleteAccountTarget) return;
          onUpdateState(
            (prev) => ({
              ...prev,
              chartAccounts: (prev.chartAccounts || []).filter(
                (a) => a.id !== deleteAccountTarget.id,
              ),
            }),
            `Excluiu conta contábil ${deleteAccountTarget.codigo} — ${deleteAccountTarget.nome}`,
          );
          setDeleteAccountTarget(null);
          onNotify('Conta contábil removida do Plano de Contas.', true);
        }}
        onCancel={() => setDeleteAccountTarget(null)}
      />
      <UnifiedReportModal
        open={unifiedReportOpen}
        state={state}
        reportKey={
          primaryTab === 'lancamentos'
            ? 'contab_diario'
            : primaryTab === 'livros_encerramento'
              ? 'contab_balancete'
              : 'contab_balanco'
        }
        context="escritorio_em_nome_cliente"
        targetClientId={effectiveClientId}
        allowCompanySwitch
        actorName={effectiveActorName}
        onClose={() => setUnifiedReportOpen(false)}
        onPreviewFile={onPreviewFile}
        onUpdateState={onUpdateState}
        onNotify={onNotify}
      />
    </div>
  );
}
