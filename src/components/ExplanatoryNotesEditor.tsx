import { useEffect, useState } from 'react';
import {
  Download,
  Eye,
  FileText,
  Plus,
  RefreshCw,
  Save,
  Trash2,
} from 'lucide-react';
import {
  BalanceBookTerms,
  Client,
  ClientExplanatoryNotes,
  ExplanatoryNoteItem,
  ProviderConfig,
} from '../types/apex';
import { AccountingDreReport, BalanceSheetReport } from '../utils/accounting';
import { buildDefaultExplanatoryNotes } from '../utils/accountingBooks';
import { generateExplanatoryNotesPdf } from '../utils/accountingBooksPdf';
import { ResolvedDocumentAccountant } from '../utils/accountants';
import { formatDate, todayIso, uid } from '../utils/format';
import { buildPdfPreviewTarget } from '../utils/confirmDelete';
import { triggerDownload } from '../utils/storage';
import { useConfirmAction } from './ConfirmDialogContext';
import { PreviewTarget } from './FilePreviewModal';

interface ExplanatoryNotesEditorProps {
  client: Client;
  provider: ProviderConfig;
  accountant?: ResolvedDocumentAccountant;
  periodLabel: string;
  balanceSheet?: BalanceSheetReport | null;
  dre?: AccountingDreReport | null;
  savedNotes?: ClientExplanatoryNotes;
  terms?: BalanceBookTerms;
  onSaveNotes: (notes: ClientExplanatoryNotes) => void;
  onPreviewFile?: (target: PreviewTarget) => void;
  onNotify: (msg: string, isOk?: boolean) => void;
}

export function ExplanatoryNotesEditor({
  client,
  provider,
  accountant,
  periodLabel,
  balanceSheet,
  dre,
  savedNotes,
  terms,
  onSaveNotes,
  onPreviewFile,
  onNotify,
}: ExplanatoryNotesEditorProps) {
  const { confirmDelete } = useConfirmAction();
  const buildInitial = (): ClientExplanatoryNotes =>
    savedNotes && savedNotes.itens && savedNotes.itens.length > 0
      ? savedNotes
      : buildDefaultExplanatoryNotes(client, provider, {
          balanceSheet,
          dre,
        });

  const [draft, setDraft] = useState<ClientExplanatoryNotes>(buildInitial);

  useEffect(() => {
    setDraft(
      savedNotes && savedNotes.itens && savedNotes.itens.length > 0
        ? savedNotes
        : buildDefaultExplanatoryNotes(client, provider, {
            balanceSheet,
            dre,
          }),
    );
    // Sync only when switching client or when persisted notes change externally
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [client.id, savedNotes]);

  const handleRegenerateTemplate = () => {
    const regenerated = buildDefaultExplanatoryNotes(client, provider, {
      exercicio: draft.exercicio || todayIso().slice(0, 4),
      balanceSheet,
      dre,
    });
    setDraft(regenerated);
    onNotify('Modelo de Notas Explicativas atualizado com os dados reais do balanço e regime tributário.', true);
  };

  const handleAddNote = () => {
    const nextNumber = `Nota ${draft.itens.length + 1}`;
    const newItem: ExplanatoryNoteItem = {
      id: `note-${uid()}`,
      numero: nextNumber,
      titulo: 'Nova Nota Explicativa',
      conteudo: '',
    };
    setDraft((prev) => ({
      ...prev,
      itens: [...prev.itens, newItem],
    }));
  };

  const handleUpdateItem = (
    id: string,
    field: keyof Omit<ExplanatoryNoteItem, 'id'>,
    value: string,
  ) => {
    setDraft((prev) => ({
      ...prev,
      itens: prev.itens.map((it) => (it.id === id ? { ...it, [field]: value } : it)),
    }));
  };

  const handleRemoveItem = async (id: string) => {
    const item = draft.itens.find((it) => it.id === id);
    const confirmed = await confirmDelete({
      entityKind: 'nota explicativa',
      entityName: item ? `${item.numero} — ${item.titulo}` : 'nota selecionada',
    });
    if (!confirmed) return;
    setDraft((prev) => ({
      ...prev,
      itens: prev.itens.filter((it) => it.id !== id),
    }));
  };

  const handleSave = () => {
    const cleaned: ClientExplanatoryNotes = {
      exercicio: draft.exercicio.trim() || todayIso().slice(0, 4),
      normaAplicada: draft.normaAplicada.trim() || 'Resolução CFC ITG 1000',
      atualizadoEm: todayIso(),
      itens: draft.itens
        .map((it, idx) => ({
          ...it,
          numero: it.numero.trim() || `Nota ${idx + 1}`,
          titulo: it.titulo.trim() || `Nota Explicativa ${idx + 1}`,
          conteudo: it.conteudo.trim(),
        }))
        .filter((it) => it.titulo || it.conteudo),
    };
    if (cleaned.itens.length === 0) {
      onNotify('Adicione ao menos uma Nota Explicativa antes de salvar.');
      return;
    }
    setDraft(cleaned);
    onSaveNotes(cleaned);
    onNotify('Notas Explicativas salvas e vinculadas às demonstrações contábeis.', true);
  };

  const buildPdf = () =>
    generateExplanatoryNotesPdf({
      client,
      periodLabel,
      provider,
      accountant,
      notes: draft,
      terms,
    });

  const handlePreviewPdf = () => {
    const generated = buildPdf();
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

  const handleDownloadPdf = async () => {
    const generated = buildPdf();
    await triggerDownload(generated.filename, generated.blob);
    onNotify(`Notas Explicativas (${generated.totalPages} folha(s)) baixadas em PDF.`, true);
  };

  return (
    <div className="space-y-4">
      {/* Header Controls */}
      <div className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F8FAFD] dark:bg-[#0D192D] p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h4 className="text-sm font-extrabold text-[#0B1F40] dark:text-[#F1F3F8] flex items-center gap-2">
              <FileText className="h-4 w-4 text-[#8C6A12] dark:text-[#D4A437]" />
              Notas Explicativas às Demonstrações Contábeis ({client.nome})
            </h4>
            <p className="text-xs text-[#4B5A73] dark:text-[#B3BFD3]">
              Obrigatórias pela Resolução CFC ITG 1000 (ME/EPP) e NBC TG 1000 (Lucro Presumido). Podem ser anexadas diretamente ao PDF do Balanço Patrimonial.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleRegenerateTemplate}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] px-3 py-1.5 text-xs font-bold text-[#0B1F40] dark:text-[#F1F3F8] hover:bg-[#F1F3F9] dark:hover:bg-[#17263F] cursor-pointer whitespace-nowrap"
            >
              <RefreshCw className="h-3.5 w-3.5 text-[#8C6A12] dark:text-[#D4A437]" />
              Gerar modelo ITG 1000 / NBC TG 1000
            </button>
            <button
              type="button"
              onClick={handlePreviewPdf}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#0B1F40]/30 dark:border-[#D4A437]/40 bg-white dark:bg-[#111F36] px-3 py-1.5 text-xs font-bold text-[#0B1F40] dark:text-[#D4A437] cursor-pointer whitespace-nowrap"
            >
              <Eye className="h-3.5 w-3.5" />
              Visualizar PDF
            </button>
            <button
              type="button"
              onClick={handleDownloadPdf}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F1F3F9] dark:bg-[#17263F] px-3 py-1.5 text-xs font-bold text-[#0B1F40] dark:text-[#F1F3F8] cursor-pointer whitespace-nowrap"
            >
              <Download className="h-3.5 w-3.5" />
              Baixar Notas (PDF)
            </button>
            <button
              type="button"
              onClick={handleSave}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#0B1F40] dark:bg-[#D4A437] text-white dark:text-[#1A1305] px-3.5 py-1.5 text-xs font-bold hover:brightness-110 cursor-pointer whitespace-nowrap"
            >
              <Save className="h-3.5 w-3.5" />
              Salvar Notas Explicativas
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-2 border-t border-[#E0E4EC] dark:border-[#22314D]">
          <label className="text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
            Exercício Social
            <input
              value={draft.exercicio}
              onChange={(e) => setDraft((prev) => ({ ...prev, exercicio: e.target.value }))}
              placeholder="2026"
              className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] px-3 py-1.5 text-xs font-mono-num text-[#0B1F40] dark:text-[#F1F3F8]"
            />
          </label>
          <label className="md:col-span-2 text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
            Norma Contábil Aplicada
            <input
              value={draft.normaAplicada}
              onChange={(e) => setDraft((prev) => ({ ...prev, normaAplicada: e.target.value }))}
              className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] px-3 py-1.5 text-xs text-[#0B1F40] dark:text-[#F1F3F8]"
            />
          </label>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#4B5A73] dark:text-[#B3BFD3]">
          <span>
            {savedNotes
              ? `Salvo para ${client.nome} em ${formatDate(savedNotes.atualizadoEm)}`
              : 'Rascunho automático carregado — clique em "Salvar Notas Explicativas" para gravar.'}
          </span>
          <button
            type="button"
            onClick={handleAddNote}
            className="inline-flex items-center gap-1 text-xs font-bold text-[#8C6A12] dark:text-[#D4A437] hover:underline cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" />
            Adicionar nova nota
          </button>
        </div>
      </div>

      {/* Editable Note Sections */}
      <div className="space-y-3">
        {draft.itens.map((item, idx) => (
          <article
            key={item.id}
            className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] p-3.5 space-y-2.5"
          >
            <div className="flex flex-wrap items-center gap-2">
              <input
                aria-label={`Número da nota ${idx + 1}`}
                value={item.numero}
                onChange={(e) => handleUpdateItem(item.id, 'numero', e.target.value)}
                className="w-24 rounded-lg border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-2.5 py-1.5 text-xs font-extrabold text-[#0B1F40] dark:text-[#D4A437]"
              />
              <input
                aria-label={`Título da nota ${idx + 1}`}
                value={item.titulo}
                onChange={(e) => handleUpdateItem(item.id, 'titulo', e.target.value)}
                placeholder="Título da Nota Explicativa"
                className="flex-1 min-w-[200px] rounded-lg border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-1.5 text-xs font-bold text-[#0B1F40] dark:text-[#F1F3F8]"
              />
              <button
                type="button"
                onClick={() => handleRemoveItem(item.id)}
                disabled={draft.itens.length <= 1}
                title="Remover nota"
                aria-label={`Remover ${item.numero}`}
                className="p-1.5 rounded-lg text-[#B03A2E] dark:text-[#F07B6E] hover:bg-[#FEF2F2] dark:hover:bg-[#2A1B22] disabled:opacity-30 cursor-pointer"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
            <textarea
              rows={3}
              aria-label={`Conteúdo de ${item.numero}`}
              value={item.conteudo}
              onChange={(e) => handleUpdateItem(item.id, 'conteudo', e.target.value)}
              placeholder="Redija a nota explicativa..."
              className="w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-xs leading-relaxed text-[#0B1F40] dark:text-[#F1F3F8]"
            />
          </article>
        ))}
      </div>
    </div>
  );
}
