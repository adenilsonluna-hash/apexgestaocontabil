import { FormEvent, useEffect, useMemo, useState } from 'react';
import {
  BookMarked,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  RotateCcw,
  Save,
  Scale,
  Sparkles,
} from 'lucide-react';
import {
  BalanceBookTerms,
  ChartAccount,
  Client,
  ClientBookNumberingRegistry,
  JournalEntry,
  ProviderConfig,
} from '../types/apex';
import { ResolvedDocumentAccountant } from '../utils/accountants';
import {
  buildDefaultBalanceBookTerms,
  buildOpeningBalanceJournalEntry,
  generateClosingTermText,
  generateOpeningTermText,
  JUNTA_COMERCIAL_BY_UF,
  OPENING_BALANCE_ACCOUNT_CODES,
} from '../utils/accounting';
import {
  formatBookNumber,
  getNextSequentialBookNumber,
  normalizeBookRegistry,
  parseBookNumber,
} from '../utils/accountingBookRegistry';
import { formatCpf } from '../utils/brDocuments';
import { brl, todayIso } from '../utils/format';

// =============================================================================
// 1. Assistente Editável de Balanço de Abertura
// =============================================================================

interface OpeningBalanceWizardProps {
  client: Client;
  chartAccounts: ChartAccount[];
  existingOpeningEntry?: JournalEntry;
  onSaveEntry: (entry: JournalEntry, isUpdate: boolean) => void;
  onNotify: (msg: string, isOk?: boolean) => void;
}

export function OpeningBalanceWizard({
  client,
  chartAccounts,
  existingOpeningEntry,
  onSaveEntry,
  onNotify,
}: OpeningBalanceWizardProps) {
  const today = todayIso();
  const [open, setOpen] = useState(!existingOpeningEntry);
  const [openingDate, setOpeningDate] = useState(
    existingOpeningEntry?.data || `${today.slice(0, 4)}-01-01`,
  );
  const [historico, setHistorico] = useState(
    existingOpeningEntry?.historico || 'Balanço de Abertura — Saldos iniciais patrimoniais',
  );
  const [valuesByAccount, setValuesByAccount] = useState<Record<string, string>>({});

  const patrimonialAccounts = useMemo(() => {
    const analytic = chartAccounts.filter(
      (a) => a.analitica && (a.grupo === 'ativo' || a.grupo === 'passivo' || a.grupo === 'pl'),
    );
    const codeOrder = new Map<string, number>(
      OPENING_BALANCE_ACCOUNT_CODES.map((c, idx) => [c, idx]),
    );
    return analytic.sort((a, b) => {
      const ia = codeOrder.has(a.codigo) ? codeOrder.get(a.codigo)! : 999;
      const ib = codeOrder.has(b.codigo) ? codeOrder.get(b.codigo)! : 999;
      if (ia !== ib) return ia - ib;
      return a.codigo.localeCompare(b.codigo, 'pt-BR', { numeric: true });
    });
  }, [chartAccounts]);

  const plAccounts = useMemo(
    () => patrimonialAccounts.filter((a) => a.grupo === 'pl'),
    [patrimonialAccounts],
  );
  const [autoContraId, setAutoContraId] = useState<string>(
    plAccounts.find((a) => a.codigo === '2.3.01.01')?.id || plAccounts[0]?.id || '',
  );

  useEffect(() => {
    setOpeningDate(existingOpeningEntry?.data || `${today.slice(0, 4)}-01-01`);
    setHistorico(
      existingOpeningEntry?.historico || 'Balanço de Abertura — Saldos iniciais patrimoniais',
    );
    const initialMap: Record<string, string> = {};
    if (existingOpeningEntry) {
      for (const line of existingOpeningEntry.lines) {
        const match =
          patrimonialAccounts.find((a) => a.id === line.accountId) ||
          patrimonialAccounts.find((a) => a.codigo === line.accountCode);
        if (match) {
          initialMap[match.id] = line.valor.toFixed(2);
        }
      }
    }
    setValuesByAccount(initialMap);
  }, [client.id, existingOpeningEntry?.id, patrimonialAccounts, today]);

  useEffect(() => {
    if (!autoContraId && plAccounts[0]?.id) {
      setAutoContraId(plAccounts.find((a) => a.codigo === '2.3.01.01')?.id || plAccounts[0].id);
    }
  }, [autoContraId, plAccounts]);

  const ativoAccounts = useMemo(
    () => patrimonialAccounts.filter((a) => a.grupo === 'ativo'),
    [patrimonialAccounts],
  );
  const passivoPlAccounts = useMemo(
    () => patrimonialAccounts.filter((a) => a.grupo === 'passivo' || a.grupo === 'pl'),
    [patrimonialAccounts],
  );

  const preview = useMemo(() => {
    let totalAtivo = 0;
    let totalPassivoPl = 0;
    for (const acc of ativoAccounts) {
      const n = Number(String(valuesByAccount[acc.id] || '').replace(',', '.')) || 0;
      if (n > 0) totalAtivo += n;
    }
    for (const acc of passivoPlAccounts) {
      const n = Number(String(valuesByAccount[acc.id] || '').replace(',', '.')) || 0;
      if (n > 0) totalPassivoPl += n;
    }
    totalAtivo = Math.round(totalAtivo * 100) / 100;
    totalPassivoPl = Math.round(totalPassivoPl * 100) / 100;
    return {
      totalAtivo,
      totalPassivoPl,
      diff: Math.round((totalAtivo - totalPassivoPl) * 100) / 100,
    };
  }, [ativoAccounts, passivoPlAccounts, valuesByAccount]);

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const balances = Object.entries(valuesByAccount)
      .map(([accountId, raw]) => ({
        accountId,
        valor: Number(String(raw).replace(',', '.')) || 0,
      }))
      .filter((b) => b.valor > 0);

    const result = buildOpeningBalanceJournalEntry({
      clientId: client.id,
      data: openingDate,
      balances,
      chartAccounts,
      autoBalanceAccountId: autoContraId,
      existingEntryId: existingOpeningEntry?.id,
      numero: existingOpeningEntry?.numero || '0001',
      historico,
      documentoRef: existingOpeningEntry?.documentoRef || 'BAL-ABERTURA',
    });

    if (!result.entry || result.error) {
      onNotify(result.error || 'Não foi possível gerar o Balanço de Abertura.');
      return;
    }

    onSaveEntry(result.entry, Boolean(existingOpeningEntry));
    setOpen(false);
    if (result.autoBalancedAmount > 0) {
      onNotify(
        `Balanço de Abertura salvo com ajuste automático de ${brl(result.autoBalancedAmount)} na contrapartida de PL.`,
        true,
      );
    } else {
      onNotify('Balanço de Abertura salvo e integrado ao Balancete e Balanço Patrimonial.', true);
    }
  };

  return (
    <div className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F8FAFD] dark:bg-[#0D192D]/70 overflow-hidden">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="w-full px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-left hover:bg-[#F1F3F9] dark:hover:bg-[#17263F]/60 transition cursor-pointer"
      >
        <div className="flex items-center gap-2">
          <Scale className="h-4 w-4 text-[#8C6A12] dark:text-[#D4A437]" />
          <div>
            <div className="text-xs font-extrabold text-[#0B1F40] dark:text-[#F1F3F8]">
              {existingOpeningEntry
                ? 'Editar Saldos do Balanço de Abertura'
                : 'Montar Balanço de Abertura (Assistente Automático)'}
            </div>
            <div className="text-[11px] text-[#4B5A73] dark:text-[#B3BFD3]">
              Informe os saldos iniciais de Ativo, Passivo e PL; a diferença é equilibrada automaticamente na conta de contrapartida.
            </div>
          </div>
        </div>
        <span className="inline-flex items-center gap-1 text-xs font-bold text-[#8C6A12] dark:text-[#D4A437]">
          {open ? 'Recolher editor' : 'Abrir editor de saldos'}
          {open ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
        </span>
      </button>

      {open && (
        <form
          onSubmit={handleSubmit}
          className="p-4 border-t border-[#E0E4EC] dark:border-[#22314D] space-y-4 bg-white dark:bg-[#111F36]"
        >
          <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
            <label className="text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
              Data do Balanço de Abertura
              <input
                type="date"
                required
                value={openingDate}
                onChange={(e) => setOpeningDate(e.target.value)}
                className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-1.5 text-xs font-semibold"
              />
            </label>
            <label className="text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3] md:col-span-2">
              Histórico contábil
              <input
                type="text"
                value={historico}
                onChange={(e) => setHistorico(e.target.value)}
                className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-1.5 text-xs"
              />
            </label>
            <label className="text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
              Contrapartida automática (PL)
              <select
                value={autoContraId}
                onChange={(e) => setAutoContraId(e.target.value)}
                className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-2.5 py-1.5 text-xs font-semibold"
              >
                {plAccounts.map((acc) => (
                  <option key={acc.id} value={acc.id}>
                    {acc.codigo} — {acc.nome}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* Ativo inputs */}
            <div className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] overflow-hidden">
              <div className="bg-[#F1F3F9] dark:bg-[#17263F] px-3 py-2 flex items-center justify-between text-xs font-extrabold text-[#0B1F40] dark:text-[#F1F3F8]">
                <span>SALDOS DE ATIVO (Bens e Direitos)</span>
                <span className="font-mono-num">{brl(preview.totalAtivo)}</span>
              </div>
              <div className="divide-y divide-[#E0E4EC] dark:divide-[#22314D] max-h-64 overflow-y-auto">
                {ativoAccounts.map((acc) => (
                  <div key={acc.id} className="px-3 py-1.5 flex items-center justify-between gap-2 text-xs">
                    <span className="min-w-0 truncate">
                      <strong className="font-mono-num text-[#4B5A73] dark:text-[#B3BFD3] mr-1.5">
                        {acc.codigo}
                      </strong>
                      {acc.nome}
                    </span>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      placeholder="0,00"
                      aria-label={`Saldo inicial ${acc.codigo} ${acc.nome}`}
                      value={valuesByAccount[acc.id] || ''}
                      onChange={(e) =>
                        setValuesByAccount((prev) => ({ ...prev, [acc.id]: e.target.value }))
                      }
                      className="w-28 shrink-0 rounded-lg border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-2 py-1 text-xs font-mono-num text-right"
                    />
                  </div>
                ))}
              </div>
            </div>

            {/* Passivo + PL inputs */}
            <div className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] overflow-hidden">
              <div className="bg-[#F1F3F9] dark:bg-[#17263F] px-3 py-2 flex items-center justify-between text-xs font-extrabold text-[#0B1F40] dark:text-[#F1F3F8]">
                <span>PASSIVO + PATRIMÔNIO LÍQUIDO</span>
                <span className="font-mono-num">{brl(preview.totalPassivoPl)}</span>
              </div>
              <div className="divide-y divide-[#E0E4EC] dark:divide-[#22314D] max-h-64 overflow-y-auto">
                {passivoPlAccounts.map((acc) => (
                  <div key={acc.id} className="px-3 py-1.5 flex items-center justify-between gap-2 text-xs">
                    <span className="min-w-0 truncate">
                      <strong className="font-mono-num text-[#4B5A73] dark:text-[#B3BFD3] mr-1.5">
                        {acc.codigo}
                      </strong>
                      {acc.nome}
                    </span>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      placeholder="0,00"
                      aria-label={`Saldo inicial ${acc.codigo} ${acc.nome}`}
                      value={valuesByAccount[acc.id] || ''}
                      onChange={(e) =>
                        setValuesByAccount((prev) => ({ ...prev, [acc.id]: e.target.value }))
                      }
                      className="w-28 shrink-0 rounded-lg border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-2 py-1 text-xs font-mono-num text-right"
                    />
                  </div>
                ))}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F8FAFD] dark:bg-[#0D192D] px-3.5 py-2.5 text-xs">
            <div className="flex flex-wrap items-center gap-3 font-mono-num">
              <span>
                Ativo: <strong>{brl(preview.totalAtivo)}</strong>
              </span>
              <span>
                Passivo + PL: <strong>{brl(preview.totalPassivoPl)}</strong>
              </span>
              {Math.abs(preview.diff) > 0.001 ? (
                <span className="inline-flex items-center gap-1 text-[#8C6A12] dark:text-[#D4A437] font-bold">
                  <Sparkles className="h-3.5 w-3.5" />
                  Diferença de {brl(Math.abs(preview.diff))} será equilibrada automaticamente no PL ao salvar
                </span>
              ) : preview.totalAtivo > 0 ? (
                <span className="inline-flex items-center gap-1 text-[#0E7A4F] dark:text-[#4CC38A] font-bold">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  Saldos perfeitamente fechados
                </span>
              ) : null}
            </div>
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#0B1F40] dark:bg-[#D4A437] text-white dark:text-[#1A1305] px-4 py-2 text-xs font-bold hover:brightness-110 cursor-pointer whitespace-nowrap"
            >
              <Save className="h-3.5 w-3.5" />
              Salvar Balanço de Abertura
            </button>
          </div>
        </form>
      )}
    </div>
  );
}

// =============================================================================
// 2. Editor de Termo de Abertura e Termo de Encerramento do Balanço
// =============================================================================

interface BalanceTermsEditorProps {
  client: Client;
  provider: ProviderConfig;
  accountant?: ResolvedDocumentAccountant;
  bookType: 'balanco' | 'balanco_abertura';
  savedTerms?: BalanceBookTerms;
  bookRegistry?: ClientBookNumberingRegistry;
  onSaveTerms: (terms: BalanceBookTerms) => void;
  onNotify: (msg: string, isOk?: boolean) => void;
}

export function BalanceTermsEditor({
  client,
  provider,
  accountant,
  bookType,
  savedTerms,
  bookRegistry,
  onSaveTerms,
  onNotify,
}: BalanceTermsEditorProps) {
  const [open, setOpen] = useState(false);

  const normRegistry = useMemo(
    () => normalizeBookRegistry(bookRegistry, parseBookNumber(savedTerms?.livroNumero, 1)),
    [bookRegistry, savedTerms?.livroNumero],
  );
  const activeAutoBookNum = formatBookNumber(getNextSequentialBookNumber(normRegistry));

  const defaultTerms = useMemo(
    () => buildDefaultBalanceBookTerms(client, provider, accountant, { bookType }),
    [client, provider, accountant, bookType],
  );

  const resolvedInitialTerms = useMemo(() => {
    const merged = savedTerms ? { ...defaultTerms, ...savedTerms } : defaultTerms;
    if (!normRegistry.controleAutomatico) return merged;
    return {
      ...merged,
      livroNumero: activeAutoBookNum,
    };
  }, [savedTerms, defaultTerms, normRegistry.controleAutomatico, activeAutoBookNum]);

  const [draft, setDraft] = useState<BalanceBookTerms>(resolvedInitialTerms);

  useEffect(() => {
    setDraft(resolvedInitialTerms);
  }, [client.id, resolvedInitialTerms]);

  const handleRegenerateTexts = () => {
    setDraft((prev) => ({
      ...prev,
      textoAbertura: generateOpeningTermText(prev, client, prev.totalFolhas),
      textoEncerramento: generateClosingTermText(prev, client, prev.totalFolhas),
    }));
    onNotify('Textos dos Termos de Abertura e Encerramento atualizados conforme os campos.', true);
  };

  const handleSave = (e: FormEvent) => {
    e.preventDefault();
    onSaveTerms(draft);
    onNotify('Termo de Abertura e Termo de Encerramento salvos e sincronizados com a sequência de livros.', true);
  };

  return (
    <div
      data-testid="balance-terms-editor"
      className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F8FAFD] dark:bg-[#0D192D]/70 overflow-hidden"
    >
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="w-full px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-left hover:bg-[#F1F3F9] dark:hover:bg-[#17263F]/60 transition cursor-pointer"
      >
        <div className="flex items-center gap-2">
          <BookMarked className="h-4 w-4 text-[#8C6A12] dark:text-[#D4A437]" />
          <div>
            <div className="text-xs font-extrabold text-[#0B1F40] dark:text-[#F1F3F8]">
              Termo de Abertura e Termo de Encerramento do Balanço
            </div>
            <div className="text-[11px] text-[#4B5A73] dark:text-[#B3BFD3]">
              Livro nº {draft.livroNumero}
              {normRegistry.controleAutomatico ? ' (sequência automática)' : ''} · {draft.juntaComercial} · Assinaturas de {draft.socioNome} e {draft.contadorNome}
              {draft.contadorCrc ? ` (${draft.contadorCrc})` : ''}
            </div>
          </div>
        </div>
        <span className="inline-flex items-center gap-1 text-xs font-bold text-[#8C6A12] dark:text-[#D4A437]">
          {open ? 'Ocultar termos' : 'Editar termos do livro'}
          {open ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
        </span>
      </button>

      {open && (
        <form
          onSubmit={handleSave}
          className="p-4 border-t border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] space-y-4"
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <label className="text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
              Nº do Livro
              <input
                value={draft.livroNumero}
                onChange={(e) => setDraft((p) => ({ ...p, livroNumero: e.target.value }))}
                className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-1.5 text-xs font-mono-num"
              />
            </label>
            <label className="text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3] sm:col-span-2">
              Título do Livro
              <input
                value={draft.tituloLivro}
                onChange={(e) => setDraft((p) => ({ ...p, tituloLivro: e.target.value }))}
                className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-1.5 text-xs"
              />
            </label>
            <label className="text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
              NIRE / Registro
              <input
                value={draft.nire}
                onChange={(e) => setDraft((p) => ({ ...p, nire: e.target.value }))}
                placeholder="Ex.: 35212345678"
                className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-1.5 text-xs font-mono-num"
              />
            </label>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <label className="text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3] sm:col-span-2">
              Junta Comercial / Cartório
              <input
                list="junta-comercial-list"
                value={draft.juntaComercial}
                onChange={(e) => setDraft((p) => ({ ...p, juntaComercial: e.target.value }))}
                className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-1.5 text-xs"
              />
              <datalist id="junta-comercial-list">
                {Object.values(JUNTA_COMERCIAL_BY_UF).map((j) => (
                  <option key={j} value={j} />
                ))}
              </datalist>
            </label>
            <label className="text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
              Início do Exercício
              <input
                type="date"
                value={draft.exercicioInicio}
                onChange={(e) => setDraft((p) => ({ ...p, exercicioInicio: e.target.value }))}
                className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-1.5 text-xs"
              />
            </label>
            <label className="text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
              Fim do Exercício
              <input
                type="date"
                value={draft.exercicioFim}
                onChange={(e) => setDraft((p) => ({ ...p, exercicioFim: e.target.value }))}
                className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-1.5 text-xs"
              />
            </label>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            <label className="text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
              Representante Legal / Sócio
              <input
                value={draft.socioNome}
                onChange={(e) => setDraft((p) => ({ ...p, socioNome: e.target.value }))}
                className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-1.5 text-xs"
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
                className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-1.5 text-xs font-mono-num"
              />
            </label>
            <label className="text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
              Cargo
              <input
                value={draft.socioCargo}
                onChange={(e) => setDraft((p) => ({ ...p, socioCargo: e.target.value }))}
                className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-1.5 text-xs"
              />
            </label>

            <label className="text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
              Contador Responsável
              <input
                value={draft.contadorNome}
                onChange={(e) => setDraft((p) => ({ ...p, contadorNome: e.target.value }))}
                className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-1.5 text-xs"
              />
            </label>
            <label className="text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
              Registro CRC
              <input
                value={draft.contadorCrc}
                onChange={(e) => setDraft((p) => ({ ...p, contadorCrc: e.target.value }))}
                placeholder="Ex.: CRC/SP 1SP123456/O-0"
                className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-1.5 text-xs font-mono-num"
              />
            </label>
            <label className="text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
              Cidade e Data de Emissão
              <div className="mt-1 grid grid-cols-2 gap-1.5">
                <input
                  value={draft.cidade}
                  onChange={(e) => setDraft((p) => ({ ...p, cidade: e.target.value }))}
                  placeholder="Cidade - UF"
                  className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-2.5 py-1.5 text-xs"
                />
                <input
                  type="date"
                  value={draft.dataEmissao}
                  onChange={(e) => setDraft((p) => ({ ...p, dataEmissao: e.target.value }))}
                  className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-2 py-1.5 text-xs"
                />
              </div>
            </label>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
            <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
              Texto do Termo de Abertura (editável)
              <textarea
                rows={4}
                value={draft.textoAbertura}
                onChange={(e) => setDraft((p) => ({ ...p, textoAbertura: e.target.value }))}
                className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] p-2.5 text-xs font-normal leading-relaxed"
              />
            </label>
            <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
              Texto do Termo de Encerramento (editável)
              <textarea
                rows={4}
                value={draft.textoEncerramento}
                onChange={(e) => setDraft((p) => ({ ...p, textoEncerramento: e.target.value }))}
                className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] p-2.5 text-xs font-normal leading-relaxed"
              />
            </label>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <button
              type="button"
              onClick={handleRegenerateTexts}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0D192D] px-3 py-1.5 text-xs font-bold hover:bg-[#E7ECF5] dark:hover:bg-[#17263F] cursor-pointer"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Atualizar textos pelos campos
            </button>
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#0B1F40] dark:bg-[#D4A437] text-white dark:text-[#1A1305] px-4 py-1.5 text-xs font-bold hover:brightness-110 cursor-pointer"
            >
              <Save className="h-3.5 w-3.5" />
              Salvar termos do livro
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
