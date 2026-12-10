import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  BookMarked,
  BookOpen,
  CheckCircle2,
  Download,
  Eye,
  Lock,
  Scale,
  Unlock,
} from 'lucide-react';
import {
  AppState,
  BalanceBookTerms,
  ChartAccount,
  Client,
  ClientBookNumberingRegistry,
  JournalEntry,
} from '../types/apex';
import {
  ACCOUNT_GROUP_LABELS,
  buildDefaultBalanceBookTerms,
  generateClosingTermText,
  generateOpeningTermText,
  JOURNAL_ORIGIN_LABELS,
} from '../utils/accounting';
import {
  formatBookNumber,
  getNextSequentialBookNumber,
  normalizeBookRegistry,
  parseBookNumber,
  registerIssuedBook,
} from '../utils/accountingBookRegistry';
import {
  buildAreClosingJournalEntry,
  buildJournalBookData,
  calculateAreClosingPreview,
  calculateGeneralLedger,
  isAccountingDateLocked,
} from '../utils/accountingBooks';
import {
  generateGeneralLedgerPdf,
  generateJournalBookPdf,
} from '../utils/accountingBooksPdf';
import {
  resolveDocumentAccountant,
  ResolvedDocumentAccountant,
} from '../utils/accountants';
import { brl, formatDate, todayIso } from '../utils/format';
import { formatCsvContent } from '../utils/reports';
import { triggerDownload } from '../utils/storage';
import { buildPdfPreviewTarget } from '../utils/confirmDelete';
import { evaluateAutomatedClosingReadiness } from '../utils/accountingNavigation';
import { AccountingBookSequenceBar } from './AccountingBookSequenceBar';
import { PreviewTarget } from './FilePreviewModal';
import { SpedExportWorkspace } from './SpedExportWorkspace';
import { KpiCard, StatusLabel } from './StatusBadge';

export type BooksSection = 'diario' | 'razao' | 'encerramento' | 'sped';

interface AccountingBooksWorkspaceProps {
  state: AppState;
  client: Client;
  chartAccounts: ChartAccount[];
  periodStart?: string;
  periodEnd?: string;
  periodLabel: string;
  accountant?: ResolvedDocumentAccountant;
  terms?: BalanceBookTerms;
  onUpdateState: (updater: (prev: AppState) => AppState, auditAction?: string) => void;
  onPreviewFile?: (target: PreviewTarget) => void;
  onNotify: (msg: string, isOk?: boolean) => void;
  controlledSection?: BooksSection;
  hideInternalTabs?: boolean;
  pendingAutoSyncCount?: number;
  isTrialBalanced?: boolean;
  entriesCount?: number;
  onSyncPendingPostings?: () => number;
}

export function AccountingBooksWorkspace({
  state,
  client,
  chartAccounts,
  periodStart,
  periodEnd,
  periodLabel,
  accountant,
  terms,
  onUpdateState,
  onPreviewFile,
  onNotify,
  controlledSection,
  hideInternalTabs = false,
  pendingAutoSyncCount = 0,
  isTrialBalanced = true,
  entriesCount,
  onSyncPendingPostings,
}: AccountingBooksWorkspaceProps) {
  const today = todayIso();
  const [section, setSection] = useState<BooksSection>('diario');
  const activeSection = controlledSection ?? section;

  // Livro Diário options
  const [includeJournalTerms, setIncludeJournalTerms] = useState(true);

  // Livro Razão Analítico filters
  const [selectedAccountId, setSelectedAccountId] = useState<string>('');
  const [ledgerSearch, setLedgerSearch] = useState('');

  // Encerramento (ARE) & Trava de Período state
  const currentLockDate = state.accountingLockDateByClient?.[client.id] || '';
  const [closingDate, setClosingDate] = useState<string>(
    periodEnd || `${today.slice(0, 4)}-12-31`,
  );
  const [autoLockAfterAre, setAutoLockAfterAre] = useState(true);

  const resolvedAccountant = accountant || resolveDocumentAccountant(state);
  const bookRegistry = useMemo(
    () =>
      normalizeBookRegistry(
        state.accountingBookRegistryByClient?.[client.id],
        parseBookNumber(terms?.livroNumero, 1),
      ),
    [state.accountingBookRegistryByClient, client.id, terms?.livroNumero],
  );
  const nextBookFormatted = formatBookNumber(getNextSequentialBookNumber(bookRegistry));

  const handleSaveFirstBookRegistry = (
    nextRegistry: ClientBookNumberingRegistry,
    nextTerms: BalanceBookTerms,
  ) => {
    onUpdateState(
      (prev) => ({
        ...prev,
        accountingBookRegistryByClient: {
          ...(prev.accountingBookRegistryByClient || {}),
          [client.id]: nextRegistry,
        },
        balanceTermsByClient: {
          ...(prev.balanceTermsByClient || {}),
          [client.id]: nextTerms,
        },
      }),
      `Atualizou 1º livro (nº ${formatBookNumber(nextRegistry.primeiroLivroNumero)}) e sequência automática (${client.nome})`,
    );
  };

  const handleRegisterBookInSequence = (params: {
    tipo: 'diario' | 'balanco' | 'balanco_abertura' | 'razao';
    exercicioInicio: string;
    exercicioFim: string;
    totalFolhas?: number;
    origem: 'encerramento' | 'emissao_pdf' | 'manual';
    forceNewSequence?: boolean;
    silent?: boolean;
  }) => {
    const baseTerms =
      terms ||
      buildDefaultBalanceBookTerms(client, state.config.prest, resolvedAccountant, {
        startDate: params.exercicioInicio,
        endDate: params.exercicioFim,
      });
    const nextNumFormatted = formatBookNumber(getNextSequentialBookNumber(bookRegistry));
    const draftForTerms: BalanceBookTerms = {
      ...baseTerms,
      livroNumero: nextNumFormatted,
      exercicioInicio: params.exercicioInicio,
      exercicioFim: params.exercicioFim,
      totalFolhas: params.totalFolhas || baseTerms.totalFolhas || 4,
    };
    const result = registerIssuedBook(bookRegistry, {
      tipo: params.tipo,
      titulo: draftForTerms.tituloLivro,
      exercicioInicio: params.exercicioInicio,
      exercicioFim: params.exercicioFim,
      totalFolhas: draftForTerms.totalFolhas,
      origem: params.origem,
      nire: draftForTerms.nire,
      juntaComercial: draftForTerms.juntaComercial,
      textoAbertura: generateOpeningTermText(draftForTerms, client, draftForTerms.totalFolhas),
      textoEncerramento: generateClosingTermText(draftForTerms, client, draftForTerms.totalFolhas),
      forceNewSequence: params.forceNewSequence,
    });

    const upcomingNumFormatted = formatBookNumber(getNextSequentialBookNumber(result.registry));
    onUpdateState(
      (prev) => ({
        ...prev,
        accountingBookRegistryByClient: {
          ...(prev.accountingBookRegistryByClient || {}),
          [client.id]: result.registry,
        },
        balanceTermsByClient: {
          ...(prev.balanceTermsByClient || {}),
          [client.id]: {
            ...draftForTerms,
            livroNumero: upcomingNumFormatted,
          },
        },
      }),
      `Registrou Livro nº ${result.book.numeroFormatado} na sequência automática (${client.nome})`,
    );

    if (!params.silent) {
      onNotify(
        result.isNew
          ? `Livro nº ${result.book.numeroFormatado} registrado na sequência! Próximo livro definido automaticamente para nº ${upcomingNumFormatted}.`
          : `Livro nº ${result.book.numeroFormatado} atualizado na sequência oficial.`,
        true,
      );
    }
    return result;
  };

  const analyticAccounts = useMemo(
    () => chartAccounts.filter((a) => a.analitica),
    [chartAccounts],
  );

  // 1. Livro Diário Data
  const journalBook = useMemo(
    () =>
      buildJournalBookData(state.journalEntries || [], client.id, {
        startDate: periodStart,
        endDate: periodEnd,
      }),
    [state.journalEntries, client.id, periodStart, periodEnd],
  );

  // 2. Livro Razão Data
  const generalLedger = useMemo(
    () =>
      calculateGeneralLedger(state.chartAccounts, state.journalEntries || [], client.id, {
        startDate: periodStart,
        endDate: periodEnd,
        accountId: selectedAccountId || undefined,
      }),
    [state.chartAccounts, state.journalEntries, client.id, periodStart, periodEnd, selectedAccountId],
  );

  const visibleLedgerAccounts = useMemo(() => {
    const q = ledgerSearch.trim().toLowerCase();
    if (!q) return generalLedger.accounts;
    return generalLedger.accounts.filter(
      (acc) =>
        `${acc.codigo} ${acc.nome}`.toLowerCase().includes(q) ||
        acc.movements.some((m) =>
          `${m.historico} ${m.numero} ${m.documentoRef || ''}`.toLowerCase().includes(q),
        ),
    );
  }, [generalLedger.accounts, ledgerSearch]);

  // 3. ARE Preview Data
  const arePreview = useMemo(
    () =>
      calculateAreClosingPreview(
        state.chartAccounts,
        state.journalEntries || [],
        client.id,
        closingDate,
      ),
    [state.chartAccounts, state.journalEntries, client.id, closingDate],
  );

  const existingAreEntries = useMemo(
    () =>
      (state.journalEntries || [])
        .filter((e) => e.cli === client.id && e.origem === 'encerramento')
        .sort((a, b) => b.data.localeCompare(a.data)),
    [state.journalEntries, client.id],
  );

  // PDF & CSV handlers — Livro Diário
  const handleJournalPdf = async (preview: boolean) => {
    const generated = generateJournalBookPdf({
      client,
      periodLabel,
      provider: state.config.prest,
      accountant,
      journalBook,
      terms,
      includeTerms: includeJournalTerms,
    });
    if (preview && onPreviewFile) {
      onPreviewFile(
        buildPdfPreviewTarget({
          name: generated.filename,
          blob: generated.blob,
        }),
      );
      return;
    }
    await triggerDownload(generated.filename, generated.blob);
    let registeredBookNum = terms?.livroNumero || nextBookFormatted;
    if (bookRegistry.controleAutomatico) {
      const regRes = handleRegisterBookInSequence({
        tipo: 'diario',
        exercicioInicio: terms?.exercicioInicio || periodStart || `${today.slice(0, 4)}-01-01`,
        exercicioFim: terms?.exercicioFim || periodEnd || `${today.slice(0, 4)}-12-31`,
        totalFolhas: generated.totalPages,
        origem: 'emissao_pdf',
        silent: true,
      });
      registeredBookNum = regRes.book.numeroFormatado;
    }
    onNotify(
      `Livro Diário Oficial nº ${registeredBookNum} (${generated.totalPages} folha(s)) baixado e controlado na sequência automática.`,
      true,
    );
  };

  // PDF & CSV handlers — Livro Razão Analítico
  const handleLedgerPdf = async (preview: boolean) => {
    const generated = generateGeneralLedgerPdf({
      client,
      periodLabel,
      provider: state.config.prest,
      accountant,
      ledger: generalLedger,
    });
    if (preview && onPreviewFile) {
      onPreviewFile(
        buildPdfPreviewTarget({
          name: generated.filename,
          blob: generated.blob,
        }),
      );
      return;
    }
    await triggerDownload(generated.filename, generated.blob);
    onNotify(
      `Livro Razão Analítico (${generated.totalPages} folha(s)) baixado em PDF.`,
      true,
    );
  };

  const handleLedgerCsv = async () => {
    const rows: Array<Array<string | number>> = [];
    for (const acc of visibleLedgerAccounts) {
      rows.push([
        acc.codigo,
        acc.nome,
        '',
        '',
        'SALDO ANTERIOR',
        '',
        '',
        `${acc.saldoAnteriorAbs.toFixed(2)} ${acc.naturezaAnterior}`,
      ]);
      for (const m of acc.movements) {
        rows.push([
          acc.codigo,
          acc.nome,
          formatDate(m.data),
          m.numero,
          m.historico,
          m.debito ? m.debito.toFixed(2) : '',
          m.credito ? m.credito.toFixed(2) : '',
          `${m.saldoAcumuladoAbs.toFixed(2)} ${m.naturezaSaldo}`,
        ]);
      }
    }
    const csv = formatCsvContent(
      ['Código', 'Conta Contábil', 'Data', 'Nº Lanç.', 'Histórico', 'Débito', 'Crédito', 'Saldo Acumulado'],
      rows,
    );
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    await triggerDownload(`livro-razao-${client.id}-${today}.csv`, blob);
    onNotify('Livro Razão Analítico exportado em CSV.', true);
  };

  // Trava de Período handler

  const handleReleaseLock = () => {
    onUpdateState(
      (prev) => {
        const nextLocks = { ...(prev.accountingLockDateByClient || {}) };
        delete nextLocks[client.id];
        return {
          ...prev,
          accountingLockDateByClient: nextLocks,
        };
      },
      `Removeu trava contábil (${client.nome})`,
    );
    onNotify('Trava de período contábil desbloqueada para ajustes.', true);
  };

  const closingReadiness = useMemo(
    () =>
      evaluateAutomatedClosingReadiness({
        entriesCount: entriesCount ?? journalBook.entryCount,
        isBalanced: isTrialBalanced && journalBook.balanced,
        pendingAutoSyncCount,
        hasOpenAreBalances: arePreview.hasOpenBalances,
        isDateLocked: isAccountingDateLocked(currentLockDate, closingDate),
      }),
    [
      entriesCount,
      journalBook.entryCount,
      journalBook.balanced,
      isTrialBalanced,
      pendingAutoSyncCount,
      arePreview.hasOpenBalances,
      currentLockDate,
      closingDate,
    ],
  );

  // One-click Automated Closing: Sync pending -> Execute ARE (if open) -> Lock period
  const handleAutomatedOneClickClose = () => {
    if (isAccountingDateLocked(currentLockDate, closingDate)) {
      onNotify(
        `Período já travado até ${formatDate(currentLockDate)}. Desbloqueie acima caso deseje reprocessar.`,
      );
      return;
    }
    if (!isTrialBalanced || !journalBook.balanced) {
      onNotify(
        'Não é possível encerrar: existe divergência entre Débitos e Créditos. Verifique os lançamentos.',
      );
      return;
    }

    const syncedNow = pendingAutoSyncCount > 0 && onSyncPendingPostings ? onSyncPendingPostings() : 0;

    const closingYear = closingDate.slice(0, 4);
    const closingBookStart = `${closingYear}-01-01`;
    const closingBookEnd = closingDate;

    const buildNextBookState = (prev: AppState) => {
      if (!bookRegistry.controleAutomatico) return {};
      const currentReg = normalizeBookRegistry(
        prev.accountingBookRegistryByClient?.[client.id],
        parseBookNumber(terms?.livroNumero, 1),
      );
      const baseTerms =
        terms ||
        buildDefaultBalanceBookTerms(client, prev.config.prest, resolvedAccountant, {
          startDate: closingBookStart,
          endDate: closingBookEnd,
        });
      const assignedFormatted = formatBookNumber(getNextSequentialBookNumber(currentReg));
      const draftForBook: BalanceBookTerms = {
        ...baseTerms,
        livroNumero: assignedFormatted,
        exercicioInicio: closingBookStart,
        exercicioFim: closingBookEnd,
      };
      const regRes = registerIssuedBook(currentReg, {
        tipo: 'diario',
        titulo: draftForBook.tituloLivro,
        exercicioInicio: closingBookStart,
        exercicioFim: closingBookEnd,
        totalFolhas: draftForBook.totalFolhas || 4,
        origem: 'encerramento',
        nire: draftForBook.nire,
        juntaComercial: draftForBook.juntaComercial,
        textoAbertura: generateOpeningTermText(draftForBook, client, draftForBook.totalFolhas),
        textoEncerramento: generateClosingTermText(draftForBook, client, draftForBook.totalFolhas),
      });
      const upcomingFormatted = formatBookNumber(getNextSequentialBookNumber(regRes.registry));
      return {
        accountingBookRegistryByClient: {
          ...(prev.accountingBookRegistryByClient || {}),
          [client.id]: regRes.registry,
        },
        balanceTermsByClient: {
          ...(prev.balanceTermsByClient || {}),
          [client.id]: {
            ...draftForBook,
            livroNumero: upcomingFormatted,
          },
        },
        __registeredNumber: regRes.book.numeroFormatado,
      };
    };

    if (arePreview.hasOpenBalances) {
      const built = buildAreClosingJournalEntry({
        accounts: state.chartAccounts,
        entries: state.journalEntries || [],
        clientId: client.id,
        closingDate,
      });

      if (!built.entry) {
        onNotify(built.error || 'Não foi possível gerar o lançamento de encerramento (ARE).');
        return;
      }

      const closingEntry: JournalEntry = built.entry;
      let assignedBookLabel = nextBookFormatted;
      onUpdateState(
        (prev) => {
          const bookPatch = buildNextBookState(prev);
          if ('__registeredNumber' in bookPatch && bookPatch.__registeredNumber) {
            assignedBookLabel = bookPatch.__registeredNumber;
          }
          const { __registeredNumber: _ignored, ...cleanBookPatch } = bookPatch as {
            __registeredNumber?: string;
            accountingBookRegistryByClient?: Record<string, ClientBookNumberingRegistry>;
            balanceTermsByClient?: Record<string, BalanceBookTerms>;
          };
          return {
            ...prev,
            journalEntries: [closingEntry, ...(prev.journalEntries || [])],
            ...cleanBookPatch,
            ...(autoLockAfterAre
              ? {
                  accountingLockDateByClient: {
                    ...(prev.accountingLockDateByClient || {}),
                    [client.id]: closingDate,
                  },
                }
              : {}),
          };
        },
        `Executou Encerramento Automático (ARE${autoLockAfterAre ? ' + Trava' : ''}) e registrou Livro nº ${assignedBookLabel} em ${formatDate(closingDate)} para ${client.nome}`,
      );

      const resultText =
        built.preview.resultadoLiquido >= 0
          ? `Lucro Líquido de ${brl(built.preview.resultadoLiquido)}`
          : `Prejuízo Líquido de ${brl(Math.abs(built.preview.resultadoLiquido))}`;

      onNotify(
        `Encerramento automático concluído!${syncedNow > 0 ? ` ${syncedNow} lançamento(s) sincronizado(s),` : ''} ${built.preview.linesToZero.length} conta(s) zerada(s), ${resultText} transferido e Livro nº ${assignedBookLabel} numerado na sequência.${autoLockAfterAre ? ` Período travado até ${formatDate(closingDate)}.` : ''}`,
        true,
      );
      return;
    }

    // No open revenue/expense balances: lock period and register book sequentially
    let assignedBookLabel = nextBookFormatted;
    onUpdateState(
      (prev) => {
        const bookPatch = buildNextBookState(prev);
        if ('__registeredNumber' in bookPatch && bookPatch.__registeredNumber) {
          assignedBookLabel = bookPatch.__registeredNumber;
        }
        const { __registeredNumber: _ignored, ...cleanBookPatch } = bookPatch as {
          __registeredNumber?: string;
          accountingBookRegistryByClient?: Record<string, ClientBookNumberingRegistry>;
          balanceTermsByClient?: Record<string, BalanceBookTerms>;
        };
        return {
          ...prev,
          ...cleanBookPatch,
          accountingLockDateByClient: {
            ...(prev.accountingLockDateByClient || {}),
            [client.id]: closingDate,
          },
        };
      },
      `Encerrou e travou competência contábil até ${formatDate(closingDate)} — Livro nº ${assignedBookLabel} (${client.nome})`,
    );
    onNotify(
      `Período encerrado e travado até ${formatDate(closingDate)} com Livro nº ${assignedBookLabel} registrado automaticamente.${syncedNow > 0 ? ` (${syncedNow} lançamento(s) sincronizado(s)).` : ''}`,
      true,
    );
  };

  return (
    <div className="space-y-4">
      {/* Sub-navigation switcher inside Livros & Fechamento */}
      <div className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] p-4 space-y-4">
        {!hideInternalTabs && (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="inline-flex flex-wrap rounded-xl bg-[#F1F3F9] dark:bg-[#17263F] p-1 border border-[#E0E4EC] dark:border-[#22314D]">
              {(
                [
                  ['diario', 'Livro Diário Oficial'],
                  ['razao', 'Livro Razão Analítico'],
                  ['encerramento', 'Encerramento (ARE) & Trava'],
                  ['sped', 'SPED ECD & ECF'],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setSection(id)}
                  className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer whitespace-nowrap ${
                    activeSection === id
                      ? 'bg-white dark:bg-[#111F36] text-[#0B1F40] dark:text-[#F1F3F8] shadow-xs'
                      : 'text-[#4B5A73] dark:text-[#B3BFD3] hover:text-[#0B1F40] dark:hover:text-[#F1F3F8]'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            {currentLockDate && (
              <div className="inline-flex items-center gap-1.5 rounded-lg border border-[#8C6A12]/40 bg-[#FDF9EC] dark:bg-[#2A261C] px-3 py-1 text-xs font-bold text-[#8C6A12] dark:text-[#D4A437]">
                <Lock className="h-3.5 w-3.5" />
                Período travado até {formatDate(currentLockDate)}
              </div>
            )}
          </div>
        )}

        {(activeSection === 'diario' || activeSection === 'razao') && (
          <AccountingBookSequenceBar
            client={client}
            provider={state.config.prest}
            accountant={resolvedAccountant}
            registry={bookRegistry}
            currentTerms={terms}
            onSaveFirstBook={handleSaveFirstBookRegistry}
            onRegisterNextBook={(range) =>
              handleRegisterBookInSequence({
                tipo: activeSection === 'razao' ? 'razao' : 'diario',
                exercicioInicio: range.exercicioInicio,
                exercicioFim: range.exercicioFim,
                origem: 'manual',
                forceNewSequence: true,
              })
            }
            onNotify={onNotify}
          />
        )}

        {/* ================================================================ */}
        {/* SUB-SECTION 1: LIVRO DIÁRIO OFICIAL                              */}
        {/* ================================================================ */}
        {activeSection === 'diario' && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-extrabold text-[#0B1F40] dark:text-[#F1F3F8] flex items-center gap-2">
                  <BookOpen className="h-4 w-4 text-[#8C6A12] dark:text-[#D4A437]" />
                  Livro Diário Oficial nº {terms?.livroNumero || nextBookFormatted} — {client.nome}
                </h3>
                <p className="text-xs text-[#4B5A73] dark:text-[#B3BFD3]">
                  Código Civil (Art. 1.180) e NBC ITG 2000 · Partidas dobradas cronológicas com Termos de Abertura e Encerramento numerados automaticamente.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleJournalPdf(true)}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-[#0B1F40]/30 dark:border-[#D4A437]/40 bg-white dark:bg-[#0D192D] px-3 py-1.5 text-xs font-bold text-[#0B1F40] dark:text-[#D4A437] cursor-pointer whitespace-nowrap"
                >
                  <Eye className="h-3.5 w-3.5" />
                  Visualizar Diário PDF
                </button>
                <button
                  type="button"
                  onClick={() => handleJournalPdf(false)}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#0B1F40] dark:bg-[#D4A437] text-white dark:text-[#1A1305] px-3.5 py-1.5 text-xs font-bold cursor-pointer whitespace-nowrap"
                >
                  <Download className="h-3.5 w-3.5" />
                  Baixar Livro Diário (PDF)
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F8FAFD] dark:bg-[#0D192D] px-3.5 py-2.5 text-xs">
              <label className="inline-flex items-center gap-2 font-semibold text-[#0B1F40] dark:text-[#F1F3F8] cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={includeJournalTerms}
                  onChange={(e) => setIncludeJournalTerms(e.target.checked)}
                  className="h-4 w-4 accent-[#0B1F40] dark:accent-[#D4A437]"
                />
                Incluir Termo de Abertura e Termo de Encerramento no Livro Diário PDF
              </label>
              <StatusLabel
                tone={journalBook.balanced ? 'success' : 'danger'}
                label={
                  journalBook.balanced
                    ? `Débitos = Créditos (${brl(journalBook.totalDebitos)})`
                    : 'Divergência entre Débitos e Créditos'
                }
                showCheck={journalBook.balanced}
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <KpiCard
                title="Lançamentos no Diário"
                value={String(journalBook.entryCount)}
                subtitle={`${journalBook.lineCount} partida(s) contábeis`}
                accentColor="#0B1F40"
              />
              <KpiCard
                title="Total de Débitos"
                value={brl(journalBook.totalDebitos)}
                subtitle={periodLabel}
                accentColor="#0E7A4F"
              />
              <KpiCard
                title="Total de Créditos"
                value={brl(journalBook.totalCreditos)}
                subtitle={journalBook.balanced ? 'Escrituração equilibrada' : 'Verificar lançamentos'}
                accentColor="#C9A23A"
              />
            </div>

            {journalBook.entries.length > 0 ? (
              <div className="overflow-x-auto rounded-xl border border-[#E0E4EC] dark:border-[#22314D]">
                <table className="w-full text-xs border-collapse min-w-[760px]">
                  <thead>
                    <tr className="bg-[#F1F3F9] dark:bg-[#17263F] text-left font-bold uppercase tracking-wider text-[#4B5A73] dark:text-[#B3BFD3]">
                      <th className="px-3 py-2.5">Data</th>
                      <th className="px-3 py-2.5">Nº</th>
                      <th className="px-3 py-2.5">D/C · Conta Contábil & Histórico</th>
                      <th className="px-3 py-2.5 text-right">Débito</th>
                      <th className="px-3 py-2.5 text-right">Crédito</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E0E4EC] dark:divide-[#22314D]">
                    {journalBook.entries.map(({ entry }) => (
                      <tr key={entry.id} className="align-top hover:bg-[#F8FAFD] dark:hover:bg-[#17263F]/40">
                        <td className="px-3 py-2.5 font-mono-num whitespace-nowrap">
                          {formatDate(entry.data)}
                        </td>
                        <td className="px-3 py-2.5 font-mono-num font-bold text-[#0B1F40] dark:text-[#D4A437] whitespace-nowrap">
                          {entry.numero || '—'}
                        </td>
                        <td className="px-3 py-2.5 space-y-1">
                          <div className="font-bold text-[#0B1F40] dark:text-[#F1F3F8]">
                            {entry.historico}
                            {entry.documentoRef && (
                              <span className="ml-2 font-mono-num text-[11px] font-normal text-[#4B5A73] dark:text-[#B3BFD3]">
                                [Doc: {entry.documentoRef}]
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] text-[#4B5A73] dark:text-[#B3BFD3] space-y-0.5">
                            {entry.lines.map((ln) => (
                              <div key={ln.id} className="flex items-center gap-1.5">
                                <span
                                  className={`font-mono-num font-extrabold w-3.5 ${
                                    ln.tipo === 'D'
                                      ? 'text-[#0B1F40] dark:text-[#7FA6EB]'
                                      : 'text-[#0E7A4F] dark:text-[#4CC38A]'
                                  }`}
                                >
                                  {ln.tipo}
                                </span>
                                <span className="font-mono-num">{ln.accountCode}</span>
                                <span>— {ln.accountName}</span>
                              </div>
                            ))}
                          </div>
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono-num space-y-0.5 whitespace-nowrap">
                          <div className="h-4" aria-hidden="true" />
                          {entry.lines.map((ln) => (
                            <div key={`${ln.id}-d`} className="text-[11px]">
                              {ln.tipo === 'D' ? brl(ln.valor) : '—'}
                            </div>
                          ))}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono-num space-y-0.5 whitespace-nowrap">
                          <div className="h-4" aria-hidden="true" />
                          {entry.lines.map((ln) => (
                            <div key={`${ln.id}-c`} className="text-[11px]">
                              {ln.tipo === 'C' ? brl(ln.valor) : '—'}
                            </div>
                          ))}
                        </td>
                      </tr>
                    ))}
                    <tr className="bg-[#0B1F40] text-white font-extrabold">
                      <td className="px-3 py-2.5" colSpan={3}>
                        TOTAIS DO LIVRO DIÁRIO ({journalBook.entryCount} lançamento(s))
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono-num">
                        {brl(journalBook.totalDebitos)}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono-num">
                        {brl(journalBook.totalCreditos)}
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] p-8 text-center text-sm text-[#4B5A73] dark:text-[#B3BFD3]">
                Nenhum lançamento registrado para {client.nome} no período selecionado.
              </div>
            )}
          </div>
        )}

        {/* ================================================================ */}
        {/* SUB-SECTION 2: LIVRO RAZÃO ANALÍTICO                             */}
        {/* ================================================================ */}
        {activeSection === 'razao' && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-extrabold text-[#0B1F40] dark:text-[#F1F3F8] flex items-center gap-2">
                  <BookMarked className="h-4 w-4 text-[#8C6A12] dark:text-[#D4A437]" />
                  Livro Razão Analítico — Conta a Conta ({client.nome})
                </h3>
                <p className="text-xs text-[#4B5A73] dark:text-[#B3BFD3]">
                  Extrato individualizado por conta analítica com saldo anterior, movimentação cronológica a débito/crédito e saldo acumulado progressivo.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleLedgerCsv}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F1F3F9] dark:bg-[#17263F] px-3 py-1.5 text-xs font-bold cursor-pointer whitespace-nowrap"
                >
                  <Download className="h-3.5 w-3.5" />
                  Exportar CSV
                </button>
                <button
                  type="button"
                  onClick={() => handleLedgerPdf(true)}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-[#0B1F40]/30 dark:border-[#D4A437]/40 bg-white dark:bg-[#0D192D] px-3 py-1.5 text-xs font-bold text-[#0B1F40] dark:text-[#D4A437] cursor-pointer whitespace-nowrap"
                >
                  <Eye className="h-3.5 w-3.5" />
                  Visualizar Razão PDF
                </button>
                <button
                  type="button"
                  onClick={() => handleLedgerPdf(false)}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#0B1F40] dark:bg-[#D4A437] text-white dark:text-[#1A1305] px-3.5 py-1.5 text-xs font-bold cursor-pointer whitespace-nowrap"
                >
                  <Download className="h-3.5 w-3.5" />
                  Baixar Razão (PDF)
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3 rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F8FAFD] dark:bg-[#0D192D] p-3">
              <label className="flex-1 min-w-[240px] text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
                Conta Analítica
                <select
                  aria-label="Selecionar conta para o Livro Razão"
                  value={selectedAccountId}
                  onChange={(e) => setSelectedAccountId(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] px-3 py-1.5 text-xs font-semibold text-[#0B1F40] dark:text-[#F1F3F8]"
                >
                  <option value="">Todas as contas com movimentação ({generalLedger.accounts.length})</option>
                  {analyticAccounts.map((acc) => (
                    <option key={acc.id} value={acc.id}>
                      {acc.codigo} — {acc.nome}
                    </option>
                  ))}
                </select>
              </label>

              <label className="flex-1 min-w-[200px] text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
                Buscar conta ou histórico
                <input
                  type="search"
                  value={ledgerSearch}
                  onChange={(e) => setLedgerSearch(e.target.value)}
                  placeholder="Filtrar por código, conta ou histórico..."
                  className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] px-3 py-1.5 text-xs text-[#0B1F40] dark:text-[#F1F3F8]"
                />
              </label>
            </div>

            {visibleLedgerAccounts.length > 0 ? (
              <div className="space-y-4">
                {visibleLedgerAccounts.map((acc) => (
                  <div
                    key={acc.accountId}
                    className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] overflow-hidden"
                  >
                    <div className="bg-[#0B1F40] text-white px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                      <div className="font-extrabold">
                        <span className="font-mono-num text-[#D4A437] mr-2">{acc.codigo}</span>
                        {acc.nome}
                        <span className="ml-2 text-[11px] font-normal text-[#B3BFD3]">
                          ({ACCOUNT_GROUP_LABELS[acc.grupo]} · Natureza {acc.natureza})
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center gap-4 font-mono-num">
                        <span>
                          Saldo Anterior: <strong>{brl(acc.saldoAnteriorAbs)} {acc.naturezaAnterior}</strong>
                        </span>
                        <span className="text-[#D4A437]">
                          Saldo Final: <strong>{brl(acc.saldoFinalAbs)} {acc.naturezaFinal}</strong>
                        </span>
                      </div>
                    </div>

                    <div className="overflow-x-auto">
                      <table className="w-full text-xs border-collapse min-w-[680px]">
                        <thead>
                          <tr className="bg-[#F1F3F9] dark:bg-[#17263F] text-left font-bold uppercase tracking-wider text-[#4B5A73] dark:text-[#B3BFD3]">
                            <th className="px-3 py-2">Data</th>
                            <th className="px-3 py-2">Nº</th>
                            <th className="px-3 py-2">Histórico / Documento</th>
                            <th className="px-3 py-2 text-right">Débito</th>
                            <th className="px-3 py-2 text-right">Crédito</th>
                            <th className="px-3 py-2 text-right">Saldo Acumulado</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#E0E4EC] dark:divide-[#22314D]">
                          {acc.movements.length === 0 ? (
                            <tr>
                              <td colSpan={6} className="px-3 py-3 text-center text-[#4B5A73] dark:text-[#B3BFD3]">
                                Sem movimentações no período (saldo anterior mantido).
                              </td>
                            </tr>
                          ) : (
                            acc.movements.map((mov, idx) => (
                              <tr key={`${mov.entryId}-${idx}`} className="hover:bg-[#F8FAFD] dark:hover:bg-[#17263F]/40">
                                <td className="px-3 py-2 font-mono-num whitespace-nowrap">
                                  {formatDate(mov.data)}
                                </td>
                                <td className="px-3 py-2 font-mono-num text-[#4B5A73] dark:text-[#B3BFD3]">
                                  {mov.numero}
                                </td>
                                <td className="px-3 py-2">
                                  <span className="font-medium text-[#0B1F40] dark:text-[#F1F3F8]">
                                    {mov.historico}
                                  </span>
                                  {mov.documentoRef && (
                                    <span className="ml-2 inline-block whitespace-nowrap font-mono-num text-[11px] text-[#4B5A73] dark:text-[#B3BFD3]">
                                      · Doc. {mov.documentoRef}
                                    </span>
                                  )}
                                </td>
                                <td className="px-3 py-2 text-right font-mono-num">
                                  {mov.debito > 0 ? brl(mov.debito) : '—'}
                                </td>
                                <td className="px-3 py-2 text-right font-mono-num">
                                  {mov.credito > 0 ? brl(mov.credito) : '—'}
                                </td>
                                <td className="px-3 py-2 text-right font-mono-num font-bold text-[#0B1F40] dark:text-[#F1F3F8] whitespace-nowrap">
                                  {brl(mov.saldoAcumuladoAbs)}{' '}
                                  <span className="text-[10px] font-extrabold text-[#8C6A12] dark:text-[#D4A437]">
                                    {mov.naturezaSaldo}
                                  </span>
                                </td>
                              </tr>
                            ))
                          )}
                          <tr className="bg-[#F8FAFD] dark:bg-[#0D192D] font-extrabold">
                            <td className="px-3 py-2" colSpan={3}>
                              Totais da Conta ({acc.movements.length} movimentação(ões))
                            </td>
                            <td className="px-3 py-2 text-right font-mono-num">
                              {brl(acc.totalDebitos)}
                            </td>
                            <td className="px-3 py-2 text-right font-mono-num">
                              {brl(acc.totalCreditos)}
                            </td>
                            <td className="px-3 py-2 text-right font-mono-num text-[#0B1F40] dark:text-[#D4A437]">
                              {brl(acc.saldoFinalAbs)} {acc.naturezaFinal}
                            </td>
                          </tr>
                        </tbody>
                      </table>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] p-8 text-center text-sm text-[#4B5A73] dark:text-[#B3BFD3]">
                Nenhuma conta com movimentação encontrada para os filtros selecionados.
              </div>
            )}
          </div>
        )}

        {/* ================================================================ */}
        {/* SUB-SECTION 3: ENCERRAMENTO AUTOMÁTICO (ARE + TRAVA)             */}
        {/* ================================================================ */}
        {activeSection === 'encerramento' && (
          <div className="space-y-4">
            {/* Automated 3-Check Readiness + 1-Click Closing Bar */}
            <div
              data-testid="accounting-auto-closing-panel"
              className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F8FAFD] dark:bg-[#0D192D] p-4 space-y-4"
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h4 className="text-sm font-extrabold text-[#0B1F40] dark:text-[#F1F3F8] flex items-center gap-2">
                    <Scale className="h-4 w-4 text-[#8C6A12] dark:text-[#D4A437]" />
                    Encerramento Automático — {client.nome}
                  </h4>
                  <p className="text-xs text-[#4B5A73] dark:text-[#B3BFD3] mt-0.5">
                    Verificação automática sem checklists manuais: sincroniza lançamentos, apura o resultado (ARE) e trava o período em um clique.
                  </p>
                </div>

                <div className="flex flex-wrap items-end gap-2.5">
                  <label className="text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
                    Data de fechamento
                    <input
                      type="date"
                      aria-label="Data de encerramento ARE"
                      value={closingDate}
                      onChange={(e) => setClosingDate(e.target.value)}
                      className="mt-1 block rounded-lg border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] px-2.5 py-1.5 text-xs font-mono-num text-[#0B1F40] dark:text-[#F1F3F8]"
                    />
                  </label>

                  {currentLockDate && isAccountingDateLocked(currentLockDate, closingDate) ? (
                    <button
                      type="button"
                      onClick={handleReleaseLock}
                      data-testid="btn-accounting-unlock-period"
                      className="inline-flex items-center gap-1.5 rounded-lg border border-[#B03A2E]/40 bg-[#FEF2F2] dark:bg-[#2A1B22] text-[#B03A2E] dark:text-[#F07B6E] px-3.5 py-2 text-xs font-bold hover:brightness-95 cursor-pointer whitespace-nowrap"
                    >
                      <Unlock className="h-3.5 w-3.5" />
                      Desbloquear período ({formatDate(currentLockDate)})
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={handleAutomatedOneClickClose}
                      disabled={!closingReadiness.readyToClose}
                      data-testid="btn-accounting-auto-close"
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[#0E7A4F] text-white px-4 py-2 text-xs font-bold hover:brightness-110 disabled:opacity-40 cursor-pointer whitespace-nowrap"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      {arePreview.hasOpenBalances
                        ? 'Encerrar (ARE) e Travar'
                        : 'Travar Período'}
                    </button>
                  )}
                </div>
              </div>

              {/* Unboxed Real-time Automated Health Checks (Zero manual checkboxes) */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-2 border-t border-[#E0E4EC] dark:border-[#22314D]">
                {closingReadiness.checks.map((chk) => (
                  <div key={chk.id} className="flex items-start gap-2 text-xs">
                    {chk.ok ? (
                      <CheckCircle2 className="h-4 w-4 text-[#0E7A4F] dark:text-[#4CC38A] shrink-0 mt-0.5" />
                    ) : (
                      <AlertTriangle className="h-4 w-4 text-[#8C6A12] dark:text-[#D4A437] shrink-0 mt-0.5" />
                    )}
                    <div className="min-w-0">
                      <div className="font-bold text-[#0B1F40] dark:text-[#F1F3F8]">
                        {chk.label}
                      </div>
                      <div className="text-[11px] text-[#4B5A73] dark:text-[#B3BFD3]">
                        {chk.detail}
                      </div>
                    </div>
                  </div>
                ))}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#E0E4EC] dark:border-[#22314D] text-xs">
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
                  <label className="inline-flex items-center gap-2 font-semibold text-[#0B1F40] dark:text-[#F1F3F8] cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={autoLockAfterAre}
                      onChange={(e) => setAutoLockAfterAre(e.target.checked)}
                      className="h-4 w-4 accent-[#0B1F40] dark:accent-[#D4A437]"
                    />
                    Travar lançamentos automaticamente até {formatDate(closingDate)} após encerrar
                  </label>
                  <span className="text-[11px] font-mono-num text-[#4B5A73] dark:text-[#B3BFD3]">
                    Livro sequencial ao encerrar:{' '}
                    <strong className="text-[#0B1F40] dark:text-[#D4A437]">
                      nº {nextBookFormatted}
                    </strong>
                  </span>
                </div>

                <div className="flex items-center gap-2 text-[11px] font-semibold">
                  {currentLockDate ? (
                    <>
                      <Lock className="h-3.5 w-3.5 text-[#8C6A12] dark:text-[#D4A437]" />
                      <span className="text-[#8C6A12] dark:text-[#D4A437]">
                        Travado até {formatDate(currentLockDate)}
                      </span>
                      {!isAccountingDateLocked(currentLockDate, closingDate) && (
                        <button
                          type="button"
                          onClick={handleReleaseLock}
                          className="text-[#B03A2E] dark:text-[#F07B6E] hover:underline ml-1 cursor-pointer"
                        >
                          Remover trava
                        </button>
                      )}
                    </>
                  ) : (
                    <span className="text-[#0E7A4F] dark:text-[#4CC38A]">
                      Período aberto para escrituração
                    </span>
                  )}
                </div>
              </div>
            </div>

            {/* Live ARE Preview Summary & Accounts to Zero */}
            <div className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <KpiCard
                  title="Receitas a Encerrar"
                  value={brl(arePreview.totalReceitasAbertas)}
                  subtitle="Contas a zerar a Débito"
                  accentColor="#0E7A4F"
                />
                <KpiCard
                  title="Custos e Despesas"
                  value={brl(arePreview.totalCustosEDespesasAbertas)}
                  subtitle="Contas a zerar a Crédito"
                  accentColor="#B03A2E"
                />
                <KpiCard
                  title={arePreview.resultadoLiquido >= 0 ? 'Lucro Líquido (ARE)' : 'Prejuízo (ARE)'}
                  value={brl(arePreview.resultadoLiquido)}
                  subtitle={`Destino: ${arePreview.destinationAccount.codigo}`}
                  accentColor={arePreview.resultadoLiquido >= 0 ? '#0B1F40' : '#B03A2E'}
                />
              </div>

              {arePreview.hasOpenBalances ? (
                <div className="overflow-x-auto rounded-xl border border-[#E0E4EC] dark:border-[#22314D]">
                  <table className="w-full text-xs border-collapse min-w-[640px]">
                    <thead>
                      <tr className="bg-[#F1F3F9] dark:bg-[#17263F] text-left font-bold uppercase tracking-wider text-[#4B5A73] dark:text-[#B3BFD3]">
                        <th className="px-3 py-2">Partida ARE</th>
                        <th className="px-3 py-2">Código</th>
                        <th className="px-3 py-2">Conta de Resultado</th>
                        <th className="px-3 py-2">Grupo</th>
                        <th className="px-3 py-2 text-right">Valor a Zerar</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E0E4EC] dark:divide-[#22314D]">
                      {arePreview.linesToZero.map((ln) => (
                        <tr key={ln.accountId}>
                          <td className="px-3 py-2 font-mono-num font-extrabold">
                            <span
                              className={
                                ln.reversingType === 'D'
                                  ? 'text-[#0B1F40] dark:text-[#7FA6EB]'
                                  : 'text-[#0E7A4F] dark:text-[#4CC38A]'
                              }
                            >
                              {ln.reversingType === 'D' ? 'D — Débito' : 'C — Crédito'}
                            </span>
                          </td>
                          <td className="px-3 py-2 font-mono-num">{ln.accountCode}</td>
                          <td className="px-3 py-2 font-semibold">{ln.accountName}</td>
                          <td className="px-3 py-2 text-[#4B5A73] dark:text-[#B3BFD3]">
                            {ACCOUNT_GROUP_LABELS[ln.grupo]}
                          </td>
                          <td className="px-3 py-2 text-right font-mono-num font-bold">
                            {brl(ln.valor)}
                          </td>
                        </tr>
                      ))}
                      {Math.abs(arePreview.resultadoLiquido) >= 0.01 && (
                        <tr className="bg-[#FDF9EC] dark:bg-[#2A261C]/70 font-extrabold">
                          <td className="px-3 py-2 font-mono-num text-[#8C6A12] dark:text-[#D4A437]">
                            {arePreview.resultadoLiquido > 0 ? 'C — Crédito' : 'D — Débito'}
                          </td>
                          <td className="px-3 py-2 font-mono-num">
                            {arePreview.destinationAccount.codigo}
                          </td>
                          <td className="px-3 py-2">
                            {arePreview.destinationAccount.nome} (Transferência do Resultado)
                          </td>
                          <td className="px-3 py-2">Patrimônio Líquido</td>
                          <td className="px-3 py-2 text-right font-mono-num">
                            {brl(Math.abs(arePreview.resultadoLiquido))}
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              ) : (
                <div className="rounded-xl border border-[#0E7A4F]/30 bg-[#F2FBF6] dark:bg-[#0F2722] px-4 py-3 text-xs text-[#0E7A4F] dark:text-[#4CC38A] font-semibold flex items-center gap-2">
                  <CheckCircle2 className="h-4 w-4 shrink-0" />
                  <span>
                    Contas de resultado até {formatDate(closingDate)} já estão zeradas. A DRE do período permanece preservada.
                  </span>
                </div>
              )}

              {/* History of ARE closings */}
              {existingAreEntries.length > 0 && (
                <div className="pt-3 border-t border-[#E0E4EC] dark:border-[#22314D] space-y-2">
                  <h5 className="text-xs font-extrabold uppercase tracking-wider text-[#4B5A73] dark:text-[#B3BFD3]">
                    Histórico de Encerramentos (ARE) ({existingAreEntries.length})
                  </h5>
                  <div className="divide-y divide-[#E0E4EC] dark:divide-[#22314D] rounded-xl border border-[#E0E4EC] dark:border-[#22314D]">
                    {existingAreEntries.map((entry) => (
                      <div
                        key={entry.id}
                        className="px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs"
                      >
                        <div>
                          <span className="font-mono-num font-extrabold text-[#0B1F40] dark:text-[#D4A437] mr-2">
                            Nº {entry.numero}
                          </span>
                          <span className="font-mono-num text-[#4B5A73] dark:text-[#B3BFD3] mr-2">
                            {formatDate(entry.data)}
                          </span>
                          <span className="font-semibold text-[#0B1F40] dark:text-[#F1F3F8]">
                            {entry.historico}
                          </span>
                        </div>
                        <span className="text-[11px] font-bold uppercase text-[#0E7A4F] dark:text-[#4CC38A]">
                          {JOURNAL_ORIGIN_LABELS[entry.origem || 'encerramento']} · {entry.lines.length} linhas
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        {activeSection === 'sped' && (
          <SpedExportWorkspace
            state={state}
            client={client}
            accountant={accountant || resolveDocumentAccountant(state)}
            terms={terms}
            onPreviewFile={onPreviewFile}
            onNotify={onNotify}
          />
        )}
      </div>
    </div>
  );
}
