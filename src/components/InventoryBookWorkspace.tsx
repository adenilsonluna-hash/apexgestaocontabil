import { FormEvent, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Boxes,
  CheckCircle2,
  Download,
  Eye,
  FileSpreadsheet,
  Pencil,
  Plus,
  Trash2,
} from 'lucide-react';
import {
  AppState,
  Client,
  InventoryClassification,
  InventoryItem,
} from '../types/apex';
import { resolveDocumentAccountant } from '../utils/accountants';
import { calculateTrialBalance } from '../utils/accounting';
import {
  buildInventoryBookCsv,
  calculateInventoryBookSummary,
  INVENTORY_CLASSIFICATION_LABELS,
} from '../utils/fiscalCompliance';
import { generateInventoryBookPdf } from '../utils/fiscalCompliancePdf';
import { brl, formatDate, todayIso, uid } from '../utils/format';
import { triggerDownload } from '../utils/storage';
import { buildPdfPreviewTarget } from '../utils/confirmDelete';
import { PreviewTarget } from './FilePreviewModal';
import { ConfirmDeleteModal, Modal } from './Modal';
import { KpiCard, StatusLabel } from './StatusBadge';

interface InventoryBookWorkspaceProps {
  state: AppState;
  client: Client;
  canDelete: boolean;
  onUpdateState: (updater: (prev: AppState) => AppState, auditAction?: string) => void;
  onPreviewFile?: (target: PreviewTarget) => void;
  onNotify: (msg: string, isOk?: boolean) => void;
}

interface InventoryDraft {
  id?: string;
  codigo: string;
  descricao: string;
  ncm: string;
  classificacao: InventoryClassification;
  unidade: string;
  quantidade: string;
  valorUnitario: string;
  dataBase: string;
  observacao: string;
}

const emptyDraft = (dataBase: string): InventoryDraft => ({
  codigo: '',
  descricao: '',
  ncm: '',
  classificacao: 'mercadoria_revenda',
  unidade: 'UN',
  quantidade: '1',
  valorUnitario: '0',
  dataBase,
  observacao: '',
});

export function InventoryBookWorkspace({
  state,
  client,
  canDelete,
  onUpdateState,
  onPreviewFile,
  onNotify,
}: InventoryBookWorkspaceProps) {
  const today = todayIso();
  const defaultYearEnd = `${today.slice(0, 4)}-12-31`;

  const [dataBase, setDataBase] = useState<string>(defaultYearEnd);
  const [search, setSearch] = useState('');
  const [classFilter, setClassFilter] = useState<'' | InventoryClassification>('');
  const [includeTerms, setIncludeTerms] = useState(true);

  const [modalOpen, setModalOpen] = useState(false);
  const [draft, setDraft] = useState<InventoryDraft>(() => emptyDraft(defaultYearEnd));
  const [deleteTarget, setDeleteTarget] = useState<InventoryItem | null>(null);

  const accountant = useMemo(() => resolveDocumentAccountant(state), [state]);
  const clientTerms = state.balanceTermsByClient?.[client.id];

  // Read accounting stock balance from account 1.1.03.01 up to dataBase
  const accountingStockBalance = useMemo(() => {
    const tb = calculateTrialBalance(
      state.chartAccounts,
      state.journalEntries || [],
      client.id,
      { endDate: dataBase },
    );
    const stockRow = tb.rows.find((r) => r.codigo === '1.1.03.01');
    if (!stockRow) return 0;
    return Math.round((stockRow.saldoDevedor - stockRow.saldoCredor) * 100) / 100;
  }, [state.chartAccounts, state.journalEntries, client.id, dataBase]);

  const summary = useMemo(
    () =>
      calculateInventoryBookSummary({
        items: state.inventoryItems || [],
        clientId: client.id,
        dataBase,
        accountingStockBalance,
      }),
    [state.inventoryItems, client.id, dataBase, accountingStockBalance],
  );

  const visibleItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    return summary.items.filter((it) => {
      if (classFilter && it.classificacao !== classFilter) return false;
      if (q) {
        const hay = `${it.codigo} ${it.descricao} ${it.ncm || ''} ${it.observacao || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [summary.items, classFilter, search]);

  const openAddModal = () => {
    setDraft(emptyDraft(dataBase));
    setModalOpen(true);
  };

  const openEditModal = (item: InventoryItem) => {
    setDraft({
      id: item.id,
      codigo: item.codigo,
      descricao: item.descricao,
      ncm: item.ncm || '',
      classificacao: item.classificacao,
      unidade: item.unidade,
      quantidade: String(item.quantidade),
      valorUnitario: String(item.valorUnitario),
      dataBase: item.dataBase,
      observacao: item.observacao || '',
    });
    setModalOpen(true);
  };

  const handleSubmitItem = (e: FormEvent) => {
    e.preventDefault();
    const codigo = draft.codigo.trim();
    const descricao = draft.descricao.trim();
    const qtd = Number(draft.quantidade.replace(',', '.'));
    const unit = Number(draft.valorUnitario.replace(',', '.'));

    if (!codigo || !descricao) {
      onNotify('Informe o código/SKU e a descrição do item de inventário.');
      return;
    }
    if (!Number.isFinite(qtd) || qtd < 0 || !Number.isFinite(unit) || unit < 0) {
      onNotify('Quantidade e valor unitário devem ser valores numéricos maiores ou iguais a zero.');
      return;
    }

    const record: InventoryItem = {
      id: draft.id || uid(),
      cli: client.id,
      dataBase: draft.dataBase || dataBase,
      codigo,
      descricao,
      ncm: draft.ncm.trim() || undefined,
      classificacao: draft.classificacao,
      unidade: (draft.unidade.trim() || 'UN').toUpperCase(),
      quantidade: Math.round(qtd * 100) / 100,
      valorUnitario: Math.round(unit * 100) / 100,
      observacao: draft.observacao.trim() || undefined,
      atualizadoEm: today,
    };

    onUpdateState(
      (prev) => {
        const list = prev.inventoryItems || [];
        const exists = list.some((it) => it.id === record.id);
        return {
          ...prev,
          inventoryItems: exists
            ? list.map((it) => (it.id === record.id ? record : it))
            : [record, ...list],
        };
      },
      draft.id
        ? `Editou item ${record.codigo} no Livro de Inventário de ${client.nome}`
        : `Adicionou item ${record.codigo} ao Livro de Inventário de ${client.nome}`,
    );

    setDataBase(record.dataBase);
    setModalOpen(false);
    onNotify(
      draft.id
        ? `Item "${record.descricao}" atualizado no inventário.`
        : `Item "${record.descricao}" adicionado ao Livro de Inventário.`,
      true,
    );
  };

  const handleExportCsv = () => {
    const csv = buildInventoryBookCsv(summary);
    const filename = `livro-registro-inventario-${client.nome
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')}-${summary.dataBase}.csv`;
    triggerDownload(filename, new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    onNotify(`Planilha CSV "${filename}" exportada.`, true);
  };

  const handleExportPdf = (preview: boolean) => {
    const { filename, blob } = generateInventoryBookPdf({
      client,
      provider: state.config.prest,
      accountant,
      summary,
      terms: clientTerms,
      includeTerms,
    });
    if (preview && onPreviewFile) {
      onPreviewFile(
        buildPdfPreviewTarget({
          name: filename,
          blob,
        }),
      );
    } else {
      triggerDownload(filename, blob);
      onNotify(`Livro de Inventário "${filename}" gerado com sucesso.`, true);
    }
  };

  const isReconciled = Math.abs(summary.diferencaContabil) < 0.01;
  const draftPreviewTotal =
    Math.max(0, Number(draft.quantidade.replace(',', '.')) || 0) *
    Math.max(0, Number(draft.valorUnitario.replace(',', '.')) || 0);

  return (
    <div className="space-y-4">
      {/* KPIs */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <KpiCard
          title="Itens Inventariados"
          value={String(summary.totalItens)}
          subtitle={`Data-base: ${formatDate(summary.dataBase)}`}
          accentColor="#0B1F40"
        />
        <KpiCard
          title="Quantidade Total em Estoque"
          value={summary.totalQuantidade.toLocaleString('pt-BR', {
            minimumFractionDigits: 2,
            maximumFractionDigits: 2,
          })}
          subtitle={`${summary.porClassificacao.length} grupo(s) fiscal(is)`}
          accentColor="#C9A23A"
        />
        <KpiCard
          title="Valor Total do Inventário"
          value={brl(summary.valorTotalInventario)}
          subtitle="Posição física (Modelo 7 / Bloco H)"
          accentColor="#0E7A4F"
        />
        <KpiCard
          title="Conciliação Contábil (1.1.03.01)"
          value={brl(summary.saldoContabilEstoque)}
          subtitle={
            isReconciled
              ? 'Conciliado com o Balanço'
              : `Diferença: ${brl(summary.diferencaContabil)}`
          }
          accentColor={isReconciled ? '#0E7A4F' : '#B03A2E'}
        />
      </div>

      {/* Reconciliation Banner */}
      <div
        className={`rounded-xl border px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs ${
          isReconciled
            ? 'border-[#0E7A4F]/30 bg-[#0E7A4F]/5 text-[#0B1F40] dark:text-[#F1F3F8]'
            : 'border-[#C9A23A]/40 bg-[#FFF9EB] dark:bg-[#231D0F] text-[#0B1F40] dark:text-[#F1F3F8]'
        }`}
      >
        <div className="flex items-center gap-2 font-semibold">
          {isReconciled ? (
            <CheckCircle2 className="h-4 w-4 text-[#0E7A4F] shrink-0" />
          ) : (
            <AlertTriangle className="h-4 w-4 text-[#8C6A12] dark:text-[#D4A437] shrink-0" />
          )}
          <span>
            Conciliação com Conta Contábil <strong>1.1.03.01 (Mercadorias / Estoques)</strong> em{' '}
            {formatDate(summary.dataBase)}: Físico{' '}
            <strong className="font-mono-num">{brl(summary.valorTotalInventario)}</strong> × Contábil{' '}
            <strong className="font-mono-num">{brl(summary.saldoContabilEstoque)}</strong>
          </span>
        </div>
        <StatusLabel
          tone={isReconciled ? 'success' : 'warning'}
          label={
            isReconciled
              ? '100% Conciliado'
              : `Diferença de ${brl(summary.diferencaContabil)}`
          }
        />
      </div>

      {/* Main Inventory Table Section */}
      <section className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] overflow-hidden">
        <div className="px-4 py-3 border-b border-[#E0E4EC] dark:border-[#22314D] flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-extrabold text-[#0B1F40] dark:text-[#F1F3F8] flex items-center gap-2">
              <Boxes className="h-4 w-4 text-[#8C6A12] dark:text-[#D4A437]" />
              Livro de Registro de Inventário — Modelo 7 / Bloco H (SPED)
            </h3>
            <p className="text-xs text-[#4B5A73] dark:text-[#B3BFD3]">
              Obrigatório para Simples Nacional (ME/EPP) e Lucro Presumido no encerramento do exercício (Art. 260 RIR/2018 & LC 123/2006).
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <label className="inline-flex items-center gap-1.5 text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
              <span>Data-base:</span>
              <input
                type="date"
                aria-label="Data-base do Livro de Inventário"
                value={dataBase}
                onChange={(e) => setDataBase(e.target.value)}
                className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-2.5 py-1 text-xs font-mono-num font-bold text-[#0B1F40] dark:text-[#F1F3F8]"
              />
            </label>

            <button
              type="button"
              onClick={openAddModal}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#0E7A4F] text-white px-3.5 py-2 text-xs font-bold hover:brightness-110 cursor-pointer whitespace-nowrap"
            >
              <Plus className="h-3.5 w-3.5" />
              Adicionar item ao inventário
            </button>
          </div>
        </div>

        {/* Filters & Export Toolbar */}
        <div className="px-4 py-2.5 bg-[#F8FAFD] dark:bg-[#0D192D] border-b border-[#E0E4EC] dark:border-[#22314D] flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar SKU, descrição ou NCM..."
              className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] px-3 py-1.5 text-xs"
            />
            <select
              aria-label="Filtrar classificação do inventário"
              value={classFilter}
              onChange={(e) => setClassFilter(e.target.value as '' | InventoryClassification)}
              className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] px-2.5 py-1.5 text-xs font-semibold"
            >
              <option value="">Todas as classificações</option>
              {(Object.keys(INVENTORY_CLASSIFICATION_LABELS) as InventoryClassification[]).map(
                (cls) => (
                  <option key={cls} value={cls}>
                    {INVENTORY_CLASSIFICATION_LABELS[cls]}
                  </option>
                ),
              )}
            </select>
            <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#4B5A73] dark:text-[#B3BFD3] cursor-pointer ml-1">
              <input
                type="checkbox"
                checked={includeTerms}
                onChange={(e) => setIncludeTerms(e.target.checked)}
                className="h-3.5 w-3.5 rounded accent-[#0B1F40]"
              />
              <span>Incluir Termos de Abertura e Encerramento no PDF</span>
            </label>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleExportCsv}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] px-3 py-1.5 text-xs font-bold cursor-pointer whitespace-nowrap"
            >
              <FileSpreadsheet className="h-3.5 w-3.5 text-[#0E7A4F]" />
              Exportar CSV
            </button>
            {onPreviewFile && (
              <button
                type="button"
                onClick={() => handleExportPdf(true)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] px-3 py-1.5 text-xs font-bold cursor-pointer whitespace-nowrap"
              >
                <Eye className="h-3.5 w-3.5" />
                Visualizar PDF
              </button>
            )}
            <button
              type="button"
              onClick={() => handleExportPdf(false)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#0B1F40] dark:bg-[#D4A437] text-white dark:text-[#1A1305] px-3 py-1.5 text-xs font-bold hover:brightness-110 cursor-pointer whitespace-nowrap"
            >
              <Download className="h-3.5 w-3.5" />
              Baixar Livro Inventário (PDF)
            </button>
          </div>
        </div>

        {/* Table */}
        <div className="overflow-x-auto">
          {visibleItems.length > 0 ? (
            <table className="w-full text-xs border-collapse min-w-[780px]">
              <thead>
                <tr className="bg-[#F1F3F9] dark:bg-[#17263F] text-left font-bold uppercase tracking-wider text-[#4B5A73] dark:text-[#B3BFD3]">
                  <th className="px-4 py-2.5">Código / SKU</th>
                  <th className="px-4 py-2.5">Descrição & Classificação</th>
                  <th className="px-4 py-2.5">NCM</th>
                  <th className="px-4 py-2.5 text-center">Unid.</th>
                  <th className="px-4 py-2.5 text-right">Qtd.</th>
                  <th className="px-4 py-2.5 text-right">Unitário (R$)</th>
                  <th className="px-4 py-2.5 text-right">Total (R$)</th>
                  <th className="px-4 py-2.5 text-right">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E0E4EC] dark:divide-[#22314D]">
                {visibleItems.map((it) => (
                  <tr key={it.id} className="hover:bg-[#F8FAFD] dark:hover:bg-[#17263F]/40">
                    <td className="px-4 py-2.5 font-mono-num font-extrabold text-[#0B1F40] dark:text-[#F1F3F8] whitespace-nowrap">
                      {it.codigo}
                    </td>
                    <td className="px-4 py-2.5">
                      <div className="font-bold text-[#0B1F40] dark:text-[#F1F3F8]">
                        {it.descricao}
                      </div>
                      <div className="text-[11px] text-[#4B5A73] dark:text-[#B3BFD3]">
                        {INVENTORY_CLASSIFICATION_LABELS[it.classificacao]}
                        {it.observacao ? ` · ${it.observacao}` : ''}
                      </div>
                    </td>
                    <td className="px-4 py-2.5 font-mono-num text-[#4B5A73] dark:text-[#B3BFD3] whitespace-nowrap">
                      {it.ncm || '—'}
                    </td>
                    <td className="px-4 py-2.5 text-center font-bold whitespace-nowrap">
                      {it.unidade}
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono-num whitespace-nowrap">
                      {it.quantidade.toLocaleString('pt-BR', {
                        minimumFractionDigits: 2,
                        maximumFractionDigits: 2,
                      })}
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono-num whitespace-nowrap">
                      {brl(it.valorUnitario)}
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono-num font-extrabold text-[#0B1F40] dark:text-[#F1F3F8] whitespace-nowrap">
                      {brl(it.valorTotal)}
                    </td>
                    <td className="px-4 py-2.5 text-right whitespace-nowrap space-x-1">
                      <button
                        type="button"
                        onClick={() => openEditModal(it)}
                        aria-label={`Editar item ${it.codigo}`}
                        className="p-1.5 rounded-lg text-[#0B1F40] dark:text-[#D4A437] hover:bg-[#F1F3F9] dark:hover:bg-[#17263F] cursor-pointer"
                        title="Editar item"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                      {canDelete && (
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(it)}
                          aria-label={`Excluir item ${it.codigo}`}
                          className="p-1.5 rounded-lg text-[#B03A2E] dark:text-[#F07B6E] hover:bg-[#FEF2F2] dark:hover:bg-[#2A1B22] cursor-pointer"
                          title="Excluir item"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
                <tr className="bg-[#0B1F40] text-white font-extrabold">
                  <td className="px-4 py-2.5" colSpan={6}>
                    TOTAL GERAL DO LIVRO DE INVENTÁRIO ({summary.totalItens} item(ns) · {formatDate(summary.dataBase)})
                  </td>
                  <td className="px-4 py-2.5 text-right font-mono-num">
                    {brl(summary.valorTotalInventario)}
                  </td>
                  <td />
                </tr>
              </tbody>
            </table>
          ) : (
            <div className="p-8 text-center text-sm text-[#4B5A73] dark:text-[#B3BFD3] space-y-2">
              <p>
                Nenhum item de estoque cadastrado para {client.nome} na data-base{' '}
                <strong>{formatDate(dataBase)}</strong>.
              </p>
              <p className="text-xs">
                Clique em <strong>"Adicionar item ao inventário"</strong> acima para registrar mercadorias, matérias-primas ou insumos (ou gere o PDF zerado com Termo de Abertura e Encerramento).
              </p>
            </div>
          )}
        </div>
      </section>

      {/* Add / Edit Item Modal */}
      <Modal
        open={modalOpen}
        title={draft.id ? 'Editar Item do Livro de Inventário' : 'Novo Item — Livro de Inventário (Modelo 7)'}
        onClose={() => setModalOpen(false)}
        maxWidthClass="max-w-lg"
      >
        <form onSubmit={handleSubmitItem} className="space-y-3 text-xs">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="block space-y-1">
              <span className="font-bold text-[#0B1F40] dark:text-[#F1F3F8]">Código / SKU *</span>
              <input
                type="text"
                required
                value={draft.codigo}
                onChange={(e) => setDraft((p) => ({ ...p, codigo: e.target.value }))}
                placeholder="Ex.: EST-001"
                className="w-full rounded-lg border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 font-mono-num font-bold"
              />
            </label>
            <label className="block space-y-1">
              <span className="font-bold text-[#0B1F40] dark:text-[#F1F3F8]">Data-Base *</span>
              <input
                type="date"
                required
                value={draft.dataBase}
                onChange={(e) => setDraft((p) => ({ ...p, dataBase: e.target.value }))}
                className="w-full rounded-lg border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 font-mono-num font-bold"
              />
            </label>
          </div>

          <label className="block space-y-1">
            <span className="font-bold text-[#0B1F40] dark:text-[#F1F3F8]">
              Descrição do Produto / Mercadoria *
            </span>
            <input
              type="text"
              required
              value={draft.descricao}
              onChange={(e) => setDraft((p) => ({ ...p, descricao: e.target.value }))}
              placeholder="Ex.: Notebook Corporativo i7 16GB"
              className="w-full rounded-lg border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 font-semibold"
            />
          </label>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="block space-y-1">
              <span className="font-bold text-[#0B1F40] dark:text-[#F1F3F8]">Classificação Fiscal</span>
              <select
                value={draft.classificacao}
                onChange={(e) =>
                  setDraft((p) => ({
                    ...p,
                    classificacao: e.target.value as InventoryClassification,
                  }))
                }
                className="w-full rounded-lg border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 font-semibold"
              >
                {(Object.keys(INVENTORY_CLASSIFICATION_LABELS) as InventoryClassification[]).map(
                  (cls) => (
                    <option key={cls} value={cls}>
                      {INVENTORY_CLASSIFICATION_LABELS[cls]}
                    </option>
                  ),
                )}
              </select>
            </label>

            <label className="block space-y-1">
              <span className="font-bold text-[#0B1F40] dark:text-[#F1F3F8]">NCM (8 dígitos)</span>
              <input
                type="text"
                value={draft.ncm}
                onChange={(e) => setDraft((p) => ({ ...p, ncm: e.target.value }))}
                placeholder="Ex.: 8471.30.12"
                className="w-full rounded-lg border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 font-mono-num"
              />
            </label>
          </div>

          <div className="grid grid-cols-3 gap-3">
            <label className="block space-y-1">
              <span className="font-bold text-[#0B1F40] dark:text-[#F1F3F8]">Unidade</span>
              <input
                type="text"
                value={draft.unidade}
                onChange={(e) => setDraft((p) => ({ ...p, unidade: e.target.value }))}
                placeholder="UN, KG, CX"
                className="w-full rounded-lg border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 font-bold uppercase"
              />
            </label>
            <label className="block space-y-1">
              <span className="font-bold text-[#0B1F40] dark:text-[#F1F3F8]">Quantidade *</span>
              <input
                type="number"
                min="0"
                step="0.01"
                required
                value={draft.quantidade}
                onChange={(e) => setDraft((p) => ({ ...p, quantidade: e.target.value }))}
                className="w-full rounded-lg border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 font-mono-num font-bold"
              />
            </label>
            <label className="block space-y-1">
              <span className="font-bold text-[#0B1F40] dark:text-[#F1F3F8]">Valor Unitário (R$) *</span>
              <input
                type="number"
                min="0"
                step="0.01"
                required
                value={draft.valorUnitario}
                onChange={(e) => setDraft((p) => ({ ...p, valorUnitario: e.target.value }))}
                className="w-full rounded-lg border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 font-mono-num font-bold"
              />
            </label>
          </div>

          <label className="block space-y-1">
            <span className="font-bold text-[#0B1F40] dark:text-[#F1F3F8]">Observação / Localização</span>
            <input
              type="text"
              value={draft.observacao}
              onChange={(e) => setDraft((p) => ({ ...p, observacao: e.target.value }))}
              placeholder="Ex.: Almoxarifado central · Custo médio ponderado"
              className="w-full rounded-lg border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2"
            />
          </label>

          <div className="rounded-xl bg-[#F1F3F9] dark:bg-[#17263F] px-3.5 py-2.5 flex items-center justify-between">
            <span className="font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
              Valor Total Calculado do Item:
            </span>
            <span className="font-mono-num text-sm font-extrabold text-[#0B1F40] dark:text-[#D4A437]">
              {brl(draftPreviewTotal)}
            </span>
          </div>

          <div className="flex items-center justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] px-4 py-2 font-bold cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              className="rounded-xl bg-[#0B1F40] dark:bg-[#D4A437] text-white dark:text-[#1A1305] px-4 py-2 font-bold hover:brightness-110 cursor-pointer"
            >
              {draft.id ? 'Salvar alterações' : 'Salvar item no inventário'}
            </button>
          </div>
        </form>
      </Modal>

      <ConfirmDeleteModal
        open={Boolean(deleteTarget)}
        description={
          deleteTarget
            ? `Remover o item "${deleteTarget.codigo} — ${deleteTarget.descricao}" do Livro de Registro de Inventário?`
            : undefined
        }
        onConfirm={() => {
          if (!deleteTarget) return;
          onUpdateState(
            (prev) => ({
              ...prev,
              inventoryItems: (prev.inventoryItems || []).filter(
                (it) => it.id !== deleteTarget.id,
              ),
            }),
            `Removeu item ${deleteTarget.codigo} do Livro de Inventário`,
          );
          setDeleteTarget(null);
          onNotify('Item removido do Livro de Inventário.', true);
        }}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
