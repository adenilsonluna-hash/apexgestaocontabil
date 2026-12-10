import { FormEvent, useEffect, useMemo, useState } from 'react';
import {
  BookMarked,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Pencil,
  Plus,
  RotateCcw,
  Save,
} from 'lucide-react';
import {
  BalanceBookTerms,
  Client,
  ClientBookNumberingRegistry,
  ProviderConfig,
} from '../types/apex';
import { ResolvedDocumentAccountant } from '../utils/accountants';
import {
  buildDefaultBalanceBookTerms,
  generateClosingTermText,
  generateOpeningTermText,
  JUNTA_COMERCIAL_BY_UF,
} from '../utils/accounting';
import {
  formatBookNumber,
  formatSequencePreview,
  getNextSequentialBookNumber,
  normalizeBookRegistry,
  OFFICIAL_BOOK_KIND_LABELS,
  parseBookNumber,
  suggestNextBookExerciseRange,
  updateFirstBookAndResequence,
} from '../utils/accountingBookRegistry';
import { formatCpf } from '../utils/brDocuments';
import { formatDate, todayIso } from '../utils/format';
import { Modal } from './Modal';

interface FirstBookEditorModalProps {
  open: boolean;
  onClose: () => void;
  client: Client;
  provider: ProviderConfig;
  accountant?: ResolvedDocumentAccountant;
  registry: ClientBookNumberingRegistry;
  currentTerms?: BalanceBookTerms;
  onSave: (nextRegistry: ClientBookNumberingRegistry, nextTerms: BalanceBookTerms) => void;
  onNotify: (msg: string, isOk?: boolean) => void;
}

export function FirstBookEditorModal({
  open,
  onClose,
  client,
  provider,
  accountant,
  registry,
  currentTerms,
  onSave,
  onNotify,
}: FirstBookEditorModalProps) {
  const norm = useMemo(() => normalizeBookRegistry(registry), [registry]);
  const firstIssued = norm.livrosEmitidos[0];

  const baseDefaultTerms = useMemo(
    () =>
      buildDefaultBalanceBookTerms(client, provider, accountant, {
        bookType: 'balanco',
        startDate: firstIssued?.exercicioInicio || currentTerms?.exercicioInicio,
        endDate: firstIssued?.exercicioFim || currentTerms?.exercicioFim,
      }),
    [client, provider, accountant, firstIssued, currentTerms],
  );

  const [firstBookNumber, setFirstBookNumber] = useState<string>(
    String(norm.primeiroLivroNumero),
  );
  const [autoSequence, setAutoSequence] = useState<boolean>(norm.controleAutomatico);
  const [draft, setDraft] = useState<BalanceBookTerms>(baseDefaultTerms);

  useEffect(() => {
    if (!open) return;
    const merged: BalanceBookTerms = {
      ...baseDefaultTerms,
      ...(currentTerms || {}),
      livroNumero: formatBookNumber(norm.primeiroLivroNumero),
      tituloLivro: firstIssued?.titulo || currentTerms?.tituloLivro || baseDefaultTerms.tituloLivro,
      exercicioInicio:
        firstIssued?.exercicioInicio ||
        currentTerms?.exercicioInicio ||
        baseDefaultTerms.exercicioInicio,
      exercicioFim:
        firstIssued?.exercicioFim ||
        currentTerms?.exercicioFim ||
        baseDefaultTerms.exercicioFim,
      nire: firstIssued?.nire ?? currentTerms?.nire ?? baseDefaultTerms.nire,
      juntaComercial:
        firstIssued?.juntaComercial ||
        currentTerms?.juntaComercial ||
        baseDefaultTerms.juntaComercial,
      totalFolhas: firstIssued?.totalFolhas || currentTerms?.totalFolhas || baseDefaultTerms.totalFolhas,
      textoAbertura:
        firstIssued?.textoAbertura || currentTerms?.textoAbertura || baseDefaultTerms.textoAbertura,
      textoEncerramento:
        firstIssued?.textoEncerramento ||
        currentTerms?.textoEncerramento ||
        baseDefaultTerms.textoEncerramento,
    };
    setFirstBookNumber(String(norm.primeiroLivroNumero));
    setAutoSequence(norm.controleAutomatico);
    setDraft(merged);
  }, [open, norm, firstIssued, currentTerms, baseDefaultTerms]);

  const parsedStartNum = parseBookNumber(firstBookNumber, 1);
  const sequencePreview = useMemo(
    () => formatSequencePreview(parsedStartNum, norm.livrosEmitidos.length),
    [parsedStartNum, norm.livrosEmitidos.length],
  );

  const handleRegenerateTerms = () => {
    const withNumber: BalanceBookTerms = {
      ...draft,
      livroNumero: formatBookNumber(parsedStartNum),
    };
    setDraft({
      ...withNumber,
      textoAbertura: generateOpeningTermText(withNumber, client, withNumber.totalFolhas),
      textoEncerramento: generateClosingTermText(withNumber, client, withNumber.totalFolhas),
    });
    onNotify('Termos de Abertura e Encerramento do 1º livro atualizados automaticamente.', true);
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const formattedFirst = formatBookNumber(parsedStartNum);
    const updatedRegistry = updateFirstBookAndResequence(norm, {
      primeiroLivroNumero: parsedStartNum,
      controleAutomatico: autoSequence,
      tituloLivro: draft.tituloLivro,
      exercicioInicio: draft.exercicioInicio,
      exercicioFim: draft.exercicioFim,
      nire: draft.nire,
      juntaComercial: draft.juntaComercial,
      totalFolhas: draft.totalFolhas,
      textoAbertura: draft.textoAbertura,
      textoEncerramento: draft.textoEncerramento,
      editadoEm: todayIso(),
    });

    const nextActiveNumber = formatBookNumber(getNextSequentialBookNumber(updatedRegistry));
    const savedTerms: BalanceBookTerms = {
      ...draft,
      livroNumero:
        updatedRegistry.livrosEmitidos.length === 0 ? formattedFirst : nextActiveNumber,
    };

    onSave(updatedRegistry, savedTerms);
    onClose();
    onNotify(
      updatedRegistry.livrosEmitidos.length > 1
        ? `1º Livro atualizado para nº ${formattedFirst} e ${updatedRegistry.livrosEmitidos.length - 1} livro(s) seguinte(s) renumerado(s) automaticamente em sequência.`
        : `1º Livro configurado como nº ${formattedFirst} com controle automático de sequência ativo.`,
      true,
    );
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Editar 1º Livro — Abertura, Encerramento e Sequência"
      maxWidthClass="max-w-4xl"
    >
      <form
        onSubmit={handleSubmit}
        data-testid="first-book-editor-form"
        className="space-y-4"
      >
        <p className="text-xs text-[#4B5A73] dark:text-[#B3BFD3]">
          <strong>{client.nome}</strong> · Altere o número inicial e os termos de abertura/encerramento do primeiro livro; os demais seguem automaticamente na sequência.
        </p>
        {/* Top Sequential Control Strip */}
        <div className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F8FAFD] dark:bg-[#0D192D] p-3.5 space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
            <label className="text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
              Número inicial do 1º Livro
              <input
                type="number"
                min={1}
                step={1}
                required
                data-testid="input-first-book-number"
                value={firstBookNumber}
                onChange={(e) => {
                  const val = e.target.value;
                  setFirstBookNumber(val);
                  const nextFormatted = formatBookNumber(parseBookNumber(val, 1));
                  setDraft((prev) => ({ ...prev, livroNumero: nextFormatted }));
                }}
                className="mt-1 w-full rounded-lg border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] px-3 py-1.5 text-sm font-mono-num font-extrabold text-[#0B1F40] dark:text-[#D4A437]"
              />
            </label>

            <div className="sm:col-span-2 space-y-1">
              <div className="text-[11px] font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
                Prévia da sequência automática
              </div>
              <div
                data-testid="first-book-sequence-preview"
                className="rounded-lg border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] px-3 py-1.5 text-xs font-mono-num font-bold text-[#0B1F40] dark:text-[#F1F3F8]"
              >
                {sequencePreview}
              </div>
            </div>
          </div>

          <label className="inline-flex items-center gap-2 text-xs font-semibold text-[#0B1F40] dark:text-[#F1F3F8] cursor-pointer select-none">
            <input
              type="checkbox"
              checked={autoSequence}
              onChange={(e) => setAutoSequence(e.target.checked)}
              className="h-4 w-4 accent-[#0B1F40] dark:accent-[#D4A437]"
            />
            Manter numeração sequencial automática para todos os livros seguintes após o 1º livro
          </label>
        </div>

        {/* Book Metadata Fields */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <label className="text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3] sm:col-span-2">
            Título do 1º Livro
            <input
              value={draft.tituloLivro}
              onChange={(e) => setDraft((p) => ({ ...p, tituloLivro: e.target.value }))}
              className="mt-1 w-full rounded-lg border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-1.5 text-xs"
            />
          </label>
          <label className="text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
            NIRE / Registro
            <input
              value={draft.nire}
              onChange={(e) => setDraft((p) => ({ ...p, nire: e.target.value }))}
              placeholder="Ex.: 35212345678"
              className="mt-1 w-full rounded-lg border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-1.5 text-xs font-mono-num"
            />
          </label>
          <label className="text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
            Folhas (estimativa)
            <input
              type="number"
              min={1}
              value={draft.totalFolhas || 4}
              onChange={(e) =>
                setDraft((p) => ({
                  ...p,
                  totalFolhas: Math.max(1, Number(e.target.value) || 4),
                }))
              }
              className="mt-1 w-full rounded-lg border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-1.5 text-xs font-mono-num"
            />
          </label>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <label className="text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3] sm:col-span-2">
            Junta Comercial / Cartório
            <input
              list="first-book-junta-list"
              value={draft.juntaComercial}
              onChange={(e) => setDraft((p) => ({ ...p, juntaComercial: e.target.value }))}
              className="mt-1 w-full rounded-lg border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-1.5 text-xs"
            />
            <datalist id="first-book-junta-list">
              {Object.values(JUNTA_COMERCIAL_BY_UF).map((j) => (
                <option key={j} value={j} />
              ))}
            </datalist>
          </label>
          <label className="text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
            Início do 1º Exercício
            <input
              type="date"
              value={draft.exercicioInicio}
              onChange={(e) => setDraft((p) => ({ ...p, exercicioInicio: e.target.value }))}
              className="mt-1 w-full rounded-lg border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-1.5 text-xs font-mono-num"
            />
          </label>
          <label className="text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
            Fim do 1º Exercício
            <input
              type="date"
              value={draft.exercicioFim}
              onChange={(e) => setDraft((p) => ({ ...p, exercicioFim: e.target.value }))}
              className="mt-1 w-full rounded-lg border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-1.5 text-xs font-mono-num"
            />
          </label>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <label className="text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
            Representante Legal / Sócio
            <input
              value={draft.socioNome}
              onChange={(e) => setDraft((p) => ({ ...p, socioNome: e.target.value }))}
              className="mt-1 w-full rounded-lg border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-1.5 text-xs"
            />
          </label>
          <label className="text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
            CPF do Representante
            <input
              inputMode="numeric"
              maxLength={14}
              value={draft.socioCpf}
              onChange={(e) => setDraft((p) => ({ ...p, socioCpf: formatCpf(e.target.value) }))}
              placeholder="000.000.000-00"
              className="mt-1 w-full rounded-lg border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-1.5 text-xs font-mono-num"
            />
          </label>
          <label className="text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
            Contador Responsável
            <input
              value={draft.contadorNome}
              onChange={(e) => setDraft((p) => ({ ...p, contadorNome: e.target.value }))}
              className="mt-1 w-full rounded-lg border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-1.5 text-xs"
            />
          </label>
          <label className="text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
            Registro CRC
            <input
              value={draft.contadorCrc}
              onChange={(e) => setDraft((p) => ({ ...p, contadorCrc: e.target.value }))}
              placeholder="Ex.: CRC/SP 1SP123456/O-0"
              className="mt-1 w-full rounded-lg border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-1.5 text-xs font-mono-num"
            />
          </label>
        </div>

        {/* Editable Opening & Closing Terms of the 1st Book */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
          <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
            Termo de Abertura do 1º Livro (editável)
            <textarea
              rows={4}
              data-testid="textarea-first-book-opening"
              value={draft.textoAbertura}
              onChange={(e) => setDraft((p) => ({ ...p, textoAbertura: e.target.value }))}
              className="mt-1 w-full rounded-lg border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] p-2.5 text-xs font-normal leading-relaxed"
            />
          </label>
          <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
            Termo de Encerramento do 1º Livro (editável)
            <textarea
              rows={4}
              data-testid="textarea-first-book-closing"
              value={draft.textoEncerramento}
              onChange={(e) => setDraft((p) => ({ ...p, textoEncerramento: e.target.value }))}
              className="mt-1 w-full rounded-lg border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] p-2.5 text-xs font-normal leading-relaxed"
            />
          </label>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#E0E4EC] dark:border-[#22314D]">
          <button
            type="button"
            onClick={handleRegenerateTerms}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0D192D] px-3 py-1.5 text-xs font-bold hover:bg-[#E7ECF5] dark:hover:bg-[#17263F] cursor-pointer whitespace-nowrap"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Regerar textos oficiais
          </button>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-[#E0E4EC] dark:border-[#22314D] px-3.5 py-1.5 text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3] hover:text-[#0B1F40] dark:hover:text-white cursor-pointer whitespace-nowrap"
            >
              Cancelar
            </button>
            <button
              type="submit"
              data-testid="btn-save-first-book"
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#0B1F40] dark:bg-[#D4A437] text-white dark:text-[#1A1305] px-4 py-1.5 text-xs font-bold hover:brightness-110 cursor-pointer whitespace-nowrap"
            >
              <Save className="h-3.5 w-3.5" />
              Salvar 1º Livro e Atualizar Sequência
            </button>
          </div>
        </div>
      </form>
    </Modal>
  );
}

interface AccountingBookSequenceBarProps {
  client: Client;
  provider: ProviderConfig;
  accountant?: ResolvedDocumentAccountant;
  registry?: ClientBookNumberingRegistry;
  currentTerms?: BalanceBookTerms;
  onSaveFirstBook: (
    nextRegistry: ClientBookNumberingRegistry,
    nextTerms: BalanceBookTerms,
  ) => void;
  onRegisterNextBook: (range: { exercicioInicio: string; exercicioFim: string }) => void;
  onNotify: (msg: string, isOk?: boolean) => void;
}

export function AccountingBookSequenceBar({
  client,
  provider,
  accountant,
  registry,
  currentTerms,
  onSaveFirstBook,
  onRegisterNextBook,
  onNotify,
}: AccountingBookSequenceBarProps) {
  const [modalOpen, setModalOpen] = useState(false);
  const [historyExpanded, setHistoryExpanded] = useState(true);

  const norm = useMemo(
    () =>
      normalizeBookRegistry(
        registry,
        parseBookNumber(currentTerms?.livroNumero, 1),
      ),
    [registry, currentTerms?.livroNumero],
  );

  const nextBookNum = getNextSequentialBookNumber(norm);
  const nextBookFormatted = formatBookNumber(nextBookNum);
  const firstBookFormatted = formatBookNumber(norm.primeiroLivroNumero);
  const nextSuggestedRange = useMemo(
    () => suggestNextBookExerciseRange(norm),
    [norm],
  );

  return (
    <>
      <div
        data-testid="accounting-book-sequence-bar"
        className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F8FAFD] dark:bg-[#0D192D] overflow-hidden"
      >
        <div className="px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0 space-y-0.5">
            <div className="flex items-center gap-2">
              <BookMarked className="h-4 w-4 text-[#8C6A12] dark:text-[#D4A437] shrink-0" />
              <span className="text-xs font-extrabold text-[#0B1F40] dark:text-[#F1F3F8]">
                Controle Automático de Numeração de Livros
              </span>
            </div>
            <div
              data-testid="book-sequence-summary"
              className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] font-mono-num text-[#4B5A73] dark:text-[#B3BFD3]"
            >
              <span
                className={
                  norm.controleAutomatico
                    ? 'text-[#0E7A4F] dark:text-[#4CC38A] font-bold'
                    : 'text-[#8C6A12] dark:text-[#D4A437] font-bold'
                }
              >
                {norm.controleAutomatico ? 'Sequência automática ativa' : 'Controle manual'}
              </span>
              <span aria-hidden="true">·</span>
              <span>
                1º Livro: <strong className="text-[#0B1F40] dark:text-[#F1F3F8]">nº {firstBookFormatted}</strong>
              </span>
              <span aria-hidden="true">·</span>
              <span>
                Próximo livro: <strong className="text-[#0B1F40] dark:text-[#D4A437]">nº {nextBookFormatted}</strong>
              </span>
              <span aria-hidden="true">·</span>
              <span>
                {norm.livrosEmitidos.length === 0
                  ? 'Nenhum livro emitido ainda'
                  : `${norm.livrosEmitidos.length} livro(s) na sequência`}
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              data-testid="btn-edit-first-book"
              onClick={() => setModalOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] px-3 py-1.5 text-xs font-bold text-[#0B1F40] dark:text-[#F1F3F8] hover:bg-[#F1F3F9] dark:hover:bg-[#17263F] cursor-pointer whitespace-nowrap"
            >
              <Pencil className="h-3.5 w-3.5 text-[#8C6A12] dark:text-[#D4A437]" />
              Editar 1º Livro (Abertura e Encerramento)
            </button>

            <button
              type="button"
              data-testid="btn-register-next-book"
              onClick={() => onRegisterNextBook(nextSuggestedRange)}
              title={`Registrar livro sequencial nº ${nextBookFormatted} (${formatDate(nextSuggestedRange.exercicioInicio)} a ${formatDate(nextSuggestedRange.exercicioFim)})`}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#0E7A4F] text-white px-3 py-1.5 text-xs font-bold hover:brightness-110 cursor-pointer whitespace-nowrap"
            >
              <Plus className="h-3.5 w-3.5" />
              Registrar Livro nº {nextBookFormatted}
            </button>

            {norm.livrosEmitidos.length > 0 && (
              <button
                type="button"
                onClick={() => setHistoryExpanded((v) => !v)}
                aria-label={historyExpanded ? 'Recolher sequência de livros' : 'Expandir sequência de livros'}
                className="p-1.5 rounded-lg border border-[#E0E4EC] dark:border-[#22314D] text-[#4B5A73] dark:text-[#B3BFD3] hover:text-[#0B1F40] dark:hover:text-white cursor-pointer"
              >
                {historyExpanded ? (
                  <ChevronUp className="h-3.5 w-3.5" />
                ) : (
                  <ChevronDown className="h-3.5 w-3.5" />
                )}
              </button>
            )}
          </div>
        </div>

        {/* Sequential Issued Books History Table */}
        {norm.livrosEmitidos.length > 0 && historyExpanded && (
          <div className="border-t border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] overflow-x-auto">
            <table
              data-testid="book-sequence-table"
              className="w-full text-xs border-collapse min-w-[640px]"
            >
              <thead>
                <tr className="bg-[#F1F3F9] dark:bg-[#17263F] text-left font-bold text-[11px] text-[#4B5A73] dark:text-[#B3BFD3]">
                  <th className="px-3.5 py-2">Nº Livro</th>
                  <th className="px-3.5 py-2">Livro Contábil</th>
                  <th className="px-3.5 py-2">Exercício</th>
                  <th className="px-3.5 py-2 text-right">Folhas</th>
                  <th className="px-3.5 py-2">Emitido em</th>
                  <th className="px-3.5 py-2 text-right">Controle</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E0E4EC] dark:divide-[#22314D]">
                {norm.livrosEmitidos.map((book, idx) => (
                  <tr
                    key={book.id}
                    className="hover:bg-[#F8FAFD] dark:hover:bg-[#17263F]/40"
                  >
                    <td className="px-3.5 py-2 font-mono-num font-extrabold text-[#0B1F40] dark:text-[#D4A437] whitespace-nowrap">
                      Nº {book.numeroFormatado}
                    </td>
                    <td className="px-3.5 py-2 font-semibold text-[#0B1F40] dark:text-[#F1F3F8]">
                      {book.titulo || OFFICIAL_BOOK_KIND_LABELS[book.tipo]}
                    </td>
                    <td className="px-3.5 py-2 font-mono-num text-[#4B5A73] dark:text-[#B3BFD3] whitespace-nowrap">
                      {formatDate(book.exercicioInicio)} a {formatDate(book.exercicioFim)}
                    </td>
                    <td className="px-3.5 py-2 text-right font-mono-num text-[#4B5A73] dark:text-[#B3BFD3] whitespace-nowrap">
                      {book.totalFolhas} fl(s)
                    </td>
                    <td className="px-3.5 py-2 font-mono-num text-[#4B5A73] dark:text-[#B3BFD3] whitespace-nowrap">
                      {formatDate(book.emitidoEm)}
                    </td>
                    <td className="px-3.5 py-2 text-right whitespace-nowrap">
                      {idx === 0 ? (
                        <button
                          type="button"
                          onClick={() => setModalOpen(true)}
                          className="inline-flex items-center gap-1 text-[11px] font-bold text-[#8C6A12] dark:text-[#D4A437] hover:underline cursor-pointer"
                        >
                          <Pencil className="h-3 w-3" />
                          Editar 1º livro
                        </button>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#0E7A4F] dark:text-[#4CC38A]">
                          <CheckCircle2 className="h-3 w-3" />
                          Automático
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <FirstBookEditorModal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        client={client}
        provider={provider}
        accountant={accountant}
        registry={norm}
        currentTerms={currentTerms}
        onSave={onSaveFirstBook}
        onNotify={onNotify}
      />
    </>
  );
}
