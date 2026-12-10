import { FormEvent, useMemo, useState } from 'react';
import {
  ArrowDownCircle,
  ArrowUpCircle,
  BookText,
  Calendar,
  Download,
  Eye,
  Pencil,
  Plus,
  Trash2,
} from 'lucide-react';
import {
  AppState,
  BookkeepingEntry,
  BookkeepingType,
  Client,
} from '../types/apex';
import { resolveDocumentAccountant } from '../utils/accountants';
import { buildFormalCashBookData } from '../utils/accountingBooks';
import { generateFormalCashBookPdf } from '../utils/accountingBooksPdf';
import {
  BOOKKEEPING_EXPENSE_CATEGORIES,
  BOOKKEEPING_INCOME_CATEGORIES,
  BookkeepingPeriod,
  buildBookkeepingSummary,
} from '../utils/companyMirror';
import { formatCsvContent } from '../utils/reports';
import { brl, formatDate, todayIso, uid } from '../utils/format';
import { buildPdfPreviewTarget } from '../utils/confirmDelete';
import { triggerDownload } from '../utils/storage';
import { PreviewTarget } from './FilePreviewModal';
import { ConfirmDeleteModal, Modal } from './Modal';
import { KpiCard, StatusLabel } from './StatusBadge';

interface BookkeepingWorkspaceProps {
  state: AppState;
  client: Client;
  canDelete: boolean;
  onUpdateState: (updater: (prev: AppState) => AppState, auditAction?: string) => void;
  onPreviewFile?: (target: PreviewTarget) => void;
  onNotify: (msg: string, isOk?: boolean) => void;
}

const PAYMENT_METHODS = [
  'Pix',
  'Dinheiro',
  'Transferência bancária',
  'Cartão de débito',
  'Cartão de crédito',
  'Boleto',
  'Outro',
];

export function BookkeepingWorkspace({
  state,
  client,
  canDelete,
  onUpdateState,
  onPreviewFile,
  onNotify,
}: BookkeepingWorkspaceProps) {
  const today = todayIso();

  const [period, setPeriod] = useState<BookkeepingPeriod>('mes');
  const [selectedDate, setSelectedDate] = useState(today);
  const [startDate, setStartDate] = useState(`${today.slice(0, 7)}-01`);
  const [endDate, setEndDate] = useState(today);
  const [tipoFilter, setTipoFilter] = useState<'' | BookkeepingType>('');
  const [search, setSearch] = useState('');

  // Modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [editingEntry, setEditingEntry] = useState<BookkeepingEntry | null>(null);
  const [fData, setFData] = useState(today);
  const [fTipo, setFTipo] = useState<BookkeepingType>('entrada');
  const [fCategoria, setFCategoria] = useState<string>(BOOKKEEPING_INCOME_CATEGORIES[0]);
  const [fDescricao, setFDescricao] = useState('');
  const [fValor, setFValor] = useState('');
  const [fDocRef, setFDocRef] = useState('');
  const [fForma, setFForma] = useState('Pix');
  const [fOrigem, setFOrigem] = useState<'escritorio' | 'empresa'>('escritorio');
  const [fObs, setFObs] = useState('');

  const [deleteTarget, setDeleteTarget] = useState<BookkeepingEntry | null>(null);

  const summary = useMemo(
    () =>
      buildBookkeepingSummary(
        state.bookkeepingEntries || [],
        client.id,
        {
          period,
          selectedDate,
          startDate,
          endDate,
          tipo: tipoFilter,
          search,
        },
        today,
      ),
    [state.bookkeepingEntries, client.id, period, selectedDate, startDate, endDate, tipoFilter, search, today],
  );

  const openNewModal = (defaultTipo: BookkeepingType) => {
    setEditingEntry(null);
    setFTipo(defaultTipo);
    setFData(period === 'dia' && selectedDate ? selectedDate : today);
    setFCategoria(
      defaultTipo === 'entrada'
        ? BOOKKEEPING_INCOME_CATEGORIES[0]
        : BOOKKEEPING_EXPENSE_CATEGORIES[0],
    );
    setFDescricao('');
    setFValor('');
    setFDocRef('');
    setFForma('Pix');
    setFOrigem('escritorio');
    setFObs('');
    setModalOpen(true);
  };

  const openEditModal = (entry: BookkeepingEntry) => {
    setEditingEntry(entry);
    setFTipo(entry.tipo);
    setFData(entry.data);
    setFCategoria(entry.categoria);
    setFDescricao(entry.descricao);
    setFValor(String(entry.valor));
    setFDocRef(entry.documentoRef || '');
    setFForma(entry.forma || 'Pix');
    setFOrigem(entry.origem || 'escritorio');
    setFObs(entry.observacoes || '');
    setModalOpen(true);
  };

  const handleTipoChange = (nextTipo: BookkeepingType) => {
    setFTipo(nextTipo);
    const categories: readonly string[] =
      nextTipo === 'entrada' ? BOOKKEEPING_INCOME_CATEGORIES : BOOKKEEPING_EXPENSE_CATEGORIES;
    if (!categories.includes(fCategoria)) {
      setFCategoria(categories[0]);
    }
  };

  const handleSaveEntry = (e: FormEvent) => {
    e.preventDefault();
    const numericValue = Number(fValor);
    if (!fDescricao.trim() || !fData || !Number.isFinite(numericValue) || numericValue <= 0) {
      onNotify('Informe data, descrição e valor maior que zero.');
      return;
    }

    if (editingEntry) {
      onUpdateState(
        (prev) => ({
          ...prev,
          bookkeepingEntries: (prev.bookkeepingEntries || []).map((item) =>
            item.id === editingEntry.id
              ? {
                  ...item,
                  data: fData,
                  tipo: fTipo,
                  categoria: fCategoria.trim() || 'Geral',
                  descricao: fDescricao.trim(),
                  valor: numericValue,
                  documentoRef: fDocRef.trim() || undefined,
                  forma: fForma || undefined,
                  origem: fOrigem,
                  observacoes: fObs.trim() || undefined,
                }
              : item,
          ),
        }),
        `Editou escrituração (${fTipo}) de ${client.nome}: ${fDescricao.trim()}`,
      );
      onNotify('Lançamento de escrituração atualizado.', true);
    } else {
      const novo: BookkeepingEntry = {
        id: uid(),
        cli: client.id,
        data: fData,
        tipo: fTipo,
        categoria: fCategoria.trim() || 'Geral',
        descricao: fDescricao.trim(),
        valor: numericValue,
        documentoRef: fDocRef.trim() || undefined,
        forma: fForma || undefined,
        origem: fOrigem,
        observacoes: fObs.trim() || undefined,
      };
      onUpdateState(
        (prev) => ({
          ...prev,
          bookkeepingEntries: [novo, ...(prev.bookkeepingEntries || [])],
        }),
        `Registrou ${fTipo} na escrituração de ${client.nome}: ${novo.descricao}`,
      );
      onNotify(
        fTipo === 'entrada' ? 'Entrada diária registrada.' : 'Saída diária registrada.',
        true,
      );
    }

    setModalOpen(false);
  };

  const handleConfirmDelete = () => {
    if (!deleteTarget) return;
    onUpdateState(
      (prev) => ({
        ...prev,
        bookkeepingEntries: (prev.bookkeepingEntries || []).filter(
          (item) => item.id !== deleteTarget.id,
        ),
      }),
      `Excluiu lançamento de escrituração de ${client.nome}: ${deleteTarget.descricao}`,
    );
    setDeleteTarget(null);
    onNotify('Lançamento excluído da escrituração.', true);
  };

  const handleExportCsv = async () => {
    const headers = ['Data', 'Tipo', 'Categoria', 'Descrição', 'Documento', 'Forma', 'Origem', 'Valor (R$)'];
    const rows: Array<Array<string | number>> = summary.filtered.map((item) => [
      formatDate(item.data),
      item.tipo === 'entrada' ? 'Entrada' : 'Saída',
      item.categoria,
      item.descricao,
      item.documentoRef || '',
      item.forma || '',
      item.origem === 'empresa' ? 'Empresa' : 'Escritório',
      item.valor.toFixed(2).replace('.', ','),
    ]);
    const csv = formatCsvContent(headers, rows);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const cleanClient = client.nome
      .normalize('NFD')
      .replace(/[^\w]+/g, '-')
      .replace(/^-|-$/g, '');
    await triggerDownload(`escrituracao-${cleanClient || 'cliente'}-${today}.csv`, blob);
    onNotify('Escrituração exportada em CSV.', true);
  };

  const handleExportFormalCashBookPdf = async (preview = false) => {
    let cashStart: string | undefined;
    let cashEnd: string | undefined;
    let periodLabel = 'Acumulado Geral';

    if (period === 'hoje') {
      cashStart = today;
      cashEnd = today;
      periodLabel = `Dia ${formatDate(today)}`;
    } else if (period === 'dia') {
      cashStart = selectedDate;
      cashEnd = selectedDate;
      periodLabel = `Dia ${formatDate(selectedDate)}`;
    } else if (period === 'mes') {
      cashStart = `${today.slice(0, 7)}-01`;
      cashEnd = `${today.slice(0, 7)}-31`;
      periodLabel = `Competência ${today.slice(0, 7)}`;
    } else if (period === '30d') {
      const d = new Date(`${today}T12:00:00`);
      d.setDate(d.getDate() - 29);
      cashStart = d.toISOString().slice(0, 10);
      cashEnd = today;
      periodLabel = `${formatDate(cashStart)} a ${formatDate(today)}`;
    } else if (period === 'custom') {
      cashStart = startDate || undefined;
      cashEnd = endDate || undefined;
      periodLabel =
        cashStart && cashEnd
          ? `${formatDate(cashStart)} a ${formatDate(cashEnd)}`
          : 'Período Personalizado';
    }

    const cashBook = buildFormalCashBookData(state.bookkeepingEntries || [], client.id, {
      startDate: cashStart,
      endDate: cashEnd,
      tipo: tipoFilter,
      search,
    });
    const accountant = resolveDocumentAccountant(state);
    const generated = generateFormalCashBookPdf({
      client,
      periodLabel,
      provider: state.config.prest,
      accountant,
      cashBook,
      terms: state.balanceTermsByClient?.[client.id],
      includeTerms: true,
    });
    if (preview && onPreviewFile) {
      onPreviewFile(buildPdfPreviewTarget({ name: generated.filename, blob: generated.blob }));
      onNotify(`Visualização PDF do Livro Caixa Formal (${generated.totalPages} folha(s)) aberta.`, true);
    } else {
      await triggerDownload(generated.filename, generated.blob);
      onNotify(
        `Livro Caixa Formal (${generated.totalPages} folha(s), com Termos de Abertura e Encerramento) baixado em PDF.`,
        true,
      );
    }
  };

  const categoryOptions =
    fTipo === 'entrada' ? BOOKKEEPING_INCOME_CATEGORIES : BOOKKEEPING_EXPENSE_CATEGORIES;

  return (
    <div className="space-y-4">
      {/* KPIs do período */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <KpiCard
          title="Entradas (Receitas)"
          value={brl(summary.totalEntradas)}
          subtitle={`${summary.filtered.filter((e) => e.tipo === 'entrada').length} lançamento(s)`}
          accentColor="#0E7A4F"
        />
        <KpiCard
          title="Saídas (Despesas)"
          value={brl(summary.totalSaidas)}
          subtitle={`${summary.filtered.filter((e) => e.tipo === 'saida').length} lançamento(s)`}
          accentColor="#B03A2E"
        />
        <KpiCard
          title="Lucro / Saldo do período"
          value={brl(summary.lucroLiquido)}
          subtitle="Entradas − Saídas"
          accentColor={summary.lucroLiquido < 0 ? '#B03A2E' : '#0B1F40'}
        />
        <KpiCard
          title="Dias escriturados"
          value={String(summary.dailyGroups.length)}
          subtitle={`${summary.count} movimentação(ões) no filtro`}
          accentColor="#C9A23A"
        />
      </div>

      {/* Controls & filters */}
      <div className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-extrabold text-[#0B1F40] dark:text-[#F1F3F8]">
              Fluxo de Caixa — Escrituração diária ({client.nome})
            </h3>
            <p className="text-xs text-[#4B5A73] dark:text-[#B3BFD3]">
              Controle o livro-caixa diário da empresa por data para acompanhar receitas, despesas e lucro real.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {onPreviewFile && (
              <button
                type="button"
                onClick={() => void handleExportFormalCashBookPdf(true)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[#0284C7]/40 bg-[#F0F9FF] dark:bg-[#0284C7]/15 px-3 py-1.5 text-xs font-bold text-[#0369A1] dark:text-[#7DD3FC] hover:brightness-95 transition cursor-pointer whitespace-nowrap"
                title="Visualizar prévia do Livro Caixa Formal em PDF"
              >
                <Eye className="h-3.5 w-3.5" />
                Visualizar Livro Caixa (PDF)
              </button>
            )}
            <button
              type="button"
              onClick={() => void handleExportFormalCashBookPdf(false)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#0B1F40]/30 dark:border-[#D4A437]/40 bg-white dark:bg-[#0D192D] px-3 py-1.5 text-xs font-bold text-[#0B1F40] dark:text-[#D4A437] hover:bg-[#F1F3F9] dark:hover:bg-[#17263F] transition cursor-pointer whitespace-nowrap"
              title="Gera Livro Caixa Formal em PDF com Saldo Anterior, Saldo Progressivo, Forma/Banco e Termos de Abertura e Encerramento (LC 123/2006)"
            >
              <BookText className="h-3.5 w-3.5" />
              Livro Caixa Formal (PDF)
            </button>
            <button
              type="button"
              onClick={handleExportCsv}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F1F3F9] dark:bg-[#17263F] px-3 py-1.5 text-xs font-bold text-[#0B1F40] dark:text-[#F1F3F8] hover:bg-[#E7ECF5] dark:hover:bg-[#1F3150] transition cursor-pointer whitespace-nowrap"
            >
              <Download className="h-3.5 w-3.5" />
              Exportar CSV
            </button>
            <button
              type="button"
              onClick={() => openNewModal('entrada')}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#0E7A4F] text-white px-3.5 py-1.5 text-xs font-bold hover:brightness-110 transition cursor-pointer whitespace-nowrap"
            >
              <ArrowUpCircle className="h-3.5 w-3.5" />
              Dar Entrada
            </button>
            <button
              type="button"
              onClick={() => openNewModal('saida')}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#B03A2E] text-white px-3.5 py-1.5 text-xs font-bold hover:brightness-110 transition cursor-pointer whitespace-nowrap"
            >
              <ArrowDownCircle className="h-3.5 w-3.5" />
              Dar Saída
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-[#E0E4EC] dark:border-[#22314D]">
          <div className="inline-flex flex-wrap rounded-xl bg-[#F1F3F9] dark:bg-[#17263F] p-1 border border-[#E0E4EC] dark:border-[#22314D]">
            {(
              [
                ['hoje', 'Hoje'],
                ['dia', 'Dia específico'],
                ['mes', 'Este mês'],
                ['30d', '30 dias'],
                ['todos', 'Tudo'],
                ['custom', 'Período'],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setPeriod(id)}
                className={`px-2.5 py-1 rounded-lg text-xs font-bold transition cursor-pointer whitespace-nowrap ${
                  period === id
                    ? 'bg-white dark:bg-[#111F36] text-[#0B1F40] dark:text-[#F1F3F8] shadow-xs'
                    : 'text-[#4B5A73] dark:text-[#B3BFD3]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {period === 'dia' && (
            <input
              type="date"
              aria-label="Selecionar dia"
              value={selectedDate}
              onChange={(e) => setSelectedDate(e.target.value)}
              className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-1.5 text-xs font-mono-num"
            />
          )}

          {period === 'custom' && (
            <div className="flex items-center gap-1.5">
              <input
                type="date"
                aria-label="Data inicial"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-2.5 py-1.5 text-xs font-mono-num"
              />
              <span className="text-xs text-[#4B5A73] dark:text-[#B3BFD3]">até</span>
              <input
                type="date"
                aria-label="Data final"
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-2.5 py-1.5 text-xs font-mono-num"
              />
            </div>
          )}

          <select
            aria-label="Filtrar tipo de movimentação"
            value={tipoFilter}
            onChange={(e) => setTipoFilter(e.target.value as '' | BookkeepingType)}
            className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-1.5 text-xs font-bold"
          >
            <option value="">Todo o Fluxo de Caixa</option>
            <option value="entrada">Somente Entradas</option>
            <option value="saida">Somente Saídas</option>
          </select>

          <input
            type="search"
            placeholder="Buscar descrição, categoria, NF..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="flex-1 min-w-[200px] rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-1.5 text-sm"
          />
        </div>
      </div>

      {/* Daily Grouped Ledger */}
      {summary.dailyGroups.length > 0 ? (
        <div className="space-y-3">
          {summary.dailyGroups.map((day) => (
            <section
              key={day.data}
              className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] overflow-hidden"
            >
              <div className="px-4 py-2.5 bg-[#F1F3F9]/80 dark:bg-[#17263F]/80 border-b border-[#E0E4EC] dark:border-[#22314D] flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-sm font-extrabold text-[#0B1F40] dark:text-[#F1F3F8]">
                  <Calendar className="h-4 w-4 text-[#8C6A12] dark:text-[#D4A437]" />
                  <span className="font-mono-num">{formatDate(day.data)}</span>
                  {day.data === today && (
                    <span className="text-[11px] font-bold uppercase tracking-wider text-[#0E7A4F] dark:text-[#4CC38A]">
                      · Hoje
                    </span>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-4 text-xs font-mono-num">
                  <span className="text-[#0E7A4F] dark:text-[#4CC38A] font-bold">
                    Entradas: {brl(day.entradas)}
                  </span>
                  <span className="text-[#B03A2E] dark:text-[#F07B6E] font-bold">
                    Saídas: {brl(day.saidas)}
                  </span>
                  <span
                    className={`font-extrabold ${
                      day.saldo < 0
                        ? 'text-[#B03A2E] dark:text-[#F07B6E]'
                        : 'text-[#0B1F40] dark:text-[#F1F3F8]'
                    }`}
                  >
                    Saldo do dia: {brl(day.saldo)}
                  </span>
                </div>
              </div>

              <div className="divide-y divide-[#E0E4EC] dark:divide-[#22314D]">
                {day.entries.map((entry) => {
                  const isIncome = entry.tipo === 'entrada';
                  return (
                    <div
                      key={entry.id}
                      className="px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 text-sm hover:bg-[#F1F3F9]/50 dark:hover:bg-[#17263F]/50 transition"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <StatusLabel
                            tone={isIncome ? 'success' : 'danger'}
                            label={isIncome ? 'Entrada' : 'Saída'}
                          />
                          <span className="font-semibold text-[#0B1F40] dark:text-[#F1F3F8] truncate">
                            {entry.descricao}
                          </span>
                        </div>
                        <div className="mt-0.5 text-xs text-[#4B5A73] dark:text-[#B3BFD3] flex flex-wrap gap-2">
                          <span>{entry.categoria}</span>
                          {entry.documentoRef && (
                            <span className="font-mono-num">· Doc: {entry.documentoRef}</span>
                          )}
                          {entry.forma && <span>· {entry.forma}</span>}
                          <span>· {entry.origem === 'empresa' ? 'Lançado pela empresa' : 'Escritório'}</span>
                        </div>
                      </div>

                      <div className="flex items-center gap-3 shrink-0">
                        <span
                          className={`font-bold font-mono-num whitespace-nowrap ${
                            isIncome
                              ? 'text-[#0E7A4F] dark:text-[#4CC38A]'
                              : 'text-[#B03A2E] dark:text-[#F07B6E]'
                          }`}
                        >
                          {isIncome ? '+' : '−'} {brl(entry.valor)}
                        </span>
                        <button
                          type="button"
                          onClick={() => openEditModal(entry)}
                          title="Editar lançamento"
                          aria-label={`Editar ${entry.descricao}`}
                          className="p-1.5 rounded-lg hover:bg-[#F1F3F9] dark:hover:bg-[#17263F] cursor-pointer"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                        {canDelete && (
                          <button
                            type="button"
                            onClick={() => setDeleteTarget(entry)}
                            title="Excluir lançamento"
                            aria-label={`Excluir ${entry.descricao}`}
                            className="p-1.5 rounded-lg text-[#B03A2E] dark:text-[#F07B6E] hover:bg-[#FEF2F2] dark:hover:bg-[#2A1B22] cursor-pointer"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          ))}
        </div>
      ) : (
        <div className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] p-8 text-center space-y-3">
          <p className="text-sm text-[#4B5A73] dark:text-[#B3BFD3]">
            Nenhuma entrada ou saída diária encontrada para este cliente no filtro selecionado.
          </p>
          <div className="flex flex-wrap justify-center gap-2">
            <button
              type="button"
              onClick={() => openNewModal('entrada')}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#0B1F40] dark:bg-[#D4A437] text-white dark:text-[#1A1305] px-4 py-2 text-xs font-bold cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" />
              Registrar primeiro lançamento diário
            </button>
          </div>
        </div>
      )}

      {/* Modal: Criar / Editar Lançamento Diário */}
      <Modal
        open={modalOpen}
        title={
          editingEntry
            ? 'Editar lançamento diário'
            : fTipo === 'entrada'
              ? 'Nova entrada diária'
              : 'Nova saída diária'
        }
        onClose={() => setModalOpen(false)}
      >
        <form onSubmit={handleSaveEntry} className="space-y-3.5">
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => handleTipoChange('entrada')}
              className={`rounded-xl border py-2 text-xs font-extrabold transition cursor-pointer ${
                fTipo === 'entrada'
                  ? 'border-[#0E7A4F] bg-[#0E7A4F] text-white'
                  : 'border-[#E0E4EC] dark:border-[#22314D] text-[#4B5A73] dark:text-[#B3BFD3]'
              }`}
            >
              Entrada (Receita)
            </button>
            <button
              type="button"
              onClick={() => handleTipoChange('saida')}
              className={`rounded-xl border py-2 text-xs font-extrabold transition cursor-pointer ${
                fTipo === 'saida'
                  ? 'border-[#B03A2E] bg-[#B03A2E] text-white'
                  : 'border-[#E0E4EC] dark:border-[#22314D] text-[#4B5A73] dark:text-[#B3BFD3]'
              }`}
            >
              Saída (Despesa)
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
              Data do movimento *
              <input
                type="date"
                required
                value={fData}
                onChange={(e) => setFData(e.target.value)}
                className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal font-mono-num"
              />
            </label>
            <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
              Valor (R$) *
              <input
                type="number"
                step="0.01"
                min="0.01"
                required
                placeholder="0,00"
                value={fValor}
                onChange={(e) => setFValor(e.target.value)}
                className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal font-mono-num"
              />
            </label>
          </div>

          <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
            Descrição *
            <input
              required
              placeholder={
                fTipo === 'entrada'
                  ? 'Ex.: Vendas do dia / Nota Fiscal 1050'
                  : 'Ex.: Pagamento de fornecedor / Energia elétrica'
              }
              value={fDescricao}
              onChange={(e) => setFDescricao(e.target.value)}
              className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal"
            />
          </label>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
              Categoria
              <select
                value={fCategoria}
                onChange={(e) => setFCategoria(e.target.value)}
                className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal"
              >
                {categoryOptions.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </label>
            <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
              Forma de pagamento
              <select
                value={fForma}
                onChange={(e) => setFForma(e.target.value)}
                className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal"
              >
                {PAYMENT_METHODS.map((pm) => (
                  <option key={pm} value={pm}>
                    {pm}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
              Nº Documento / NF (opcional)
              <input
                value={fDocRef}
                onChange={(e) => setFDocRef(e.target.value)}
                placeholder="Ex.: NF-e 2041"
                className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal"
              />
            </label>
            <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
              Origem do lançamento
              <select
                value={fOrigem}
                onChange={(e) =>
                  setFOrigem(e.target.value === 'empresa' ? 'empresa' : 'escritorio')
                }
                className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal"
              >
                <option value="escritorio">Escritório contábil</option>
                <option value="empresa">Enviado pela empresa</option>
              </select>
            </label>
          </div>

          <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
            Observações (opcional)
            <input
              value={fObs}
              onChange={(e) => setFObs(e.target.value)}
              className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal"
            />
          </label>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] px-4 py-2 text-sm font-bold cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              className="rounded-xl bg-[#0B1F40] dark:bg-[#D4A437] text-white dark:text-[#1A1305] px-4 py-2 text-sm font-bold cursor-pointer"
            >
              Salvar lançamento
            </button>
          </div>
        </form>
      </Modal>

      <ConfirmDeleteModal
        open={Boolean(deleteTarget)}
        description={
          deleteTarget
            ? `Deseja excluir "${deleteTarget.descricao}" (${brl(deleteTarget.valor)}) da escrituração diária?`
            : undefined
        }
        onCancel={() => setDeleteTarget(null)}
        onConfirm={handleConfirmDelete}
      />
    </div>
  );
}
