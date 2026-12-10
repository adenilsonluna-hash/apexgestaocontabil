import {
  BalanceBookTerms,
  Client,
  ClientBookNumberingRegistry,
  IssuedAccountingBookRecord,
  OfficialBookKind,
} from '../types/apex';
import {
  generateClosingTermText,
  generateOpeningTermText,
} from './accounting';
import { todayIso } from './format';

export const OFFICIAL_BOOK_KIND_LABELS: Record<OfficialBookKind, string> = {
  diario: 'Livro Diário Geral',
  balanco: 'Livro Diário — Balanço Patrimonial',
  balanco_abertura: 'Livro Diário — Balanço de Abertura',
  razao: 'Livro Razão Analítico',
};

/**
 * Formats a positive integer book number with zero-padding (minimum 3 digits).
 * Examples: 1 -> '001', 12 -> '012', 1005 -> '1005'.
 */
export const formatBookNumber = (num: number): string => {
  const safe = Number.isFinite(num) ? Math.max(1, Math.floor(num)) : 1;
  return String(safe).padStart(3, '0');
};

/**
 * Safely parses a string or numeric book number into a positive integer >= 1.
 */
export const parseBookNumber = (raw: string | number | undefined, fallback = 1): number => {
  const cleanFallback = Number.isFinite(fallback) ? Math.max(1, Math.floor(fallback)) : 1;
  if (typeof raw === 'number') {
    return Number.isFinite(raw) && raw >= 1 ? Math.floor(raw) : cleanFallback;
  }
  const digits = String(raw || '').replace(/\D/g, '');
  if (!digits) return cleanFallback;
  const parsed = Number.parseInt(digits, 10);
  return Number.isFinite(parsed) && parsed >= 1 ? parsed : cleanFallback;
};

/**
 * Creates a clean default sequential book numbering registry for a company.
 */
export const createDefaultBookRegistry = (
  initialNumber = 1,
): ClientBookNumberingRegistry => ({
  primeiroLivroNumero: parseBookNumber(initialNumber, 1),
  controleAutomatico: true,
  livrosEmitidos: [],
});

/**
 * Normalizes a persisted or partial registry so numbering is always valid and strictly ordered.
 */
export const normalizeBookRegistry = (
  raw?: Partial<ClientBookNumberingRegistry> | null,
  fallbackInitialNumber = 1,
): ClientBookNumberingRegistry => {
  const firstNum = parseBookNumber(raw?.primeiroLivroNumero, fallbackInitialNumber);
  const controleAutomatico = raw?.controleAutomatico !== false;
  const rawList = Array.isArray(raw?.livrosEmitidos) ? raw!.livrosEmitidos : [];

  const sorted = [...rawList]
    .filter((item): item is IssuedAccountingBookRecord => Boolean(item && item.id))
    .sort((a, b) => {
      if (a.ordemNaSequencia !== b.ordemNaSequencia) {
        return a.ordemNaSequencia - b.ordemNaSequencia;
      }
      if (a.numero !== b.numero) return a.numero - b.numero;
      return (a.exercicioInicio || '').localeCompare(b.exercicioInicio || '');
    });

  const normalizedBooks = sorted.map((book, idx) => {
    const seqNumber = controleAutomatico ? firstNum + idx : parseBookNumber(book.numero, firstNum + idx);
    return {
      ...book,
      ordemNaSequencia: idx,
      numero: seqNumber,
      numeroFormatado: formatBookNumber(seqNumber),
      totalFolhas: Math.max(1, Math.floor(Number(book.totalFolhas) || 4)),
    };
  });

  return {
    primeiroLivroNumero: firstNum,
    controleAutomatico,
    primeiroLivroEditadoEm: raw?.primeiroLivroEditadoEm,
    livrosEmitidos: normalizedBooks,
  };
};

/**
 * Returns the next sequential book number to be assigned automatically.
 * - If no book has been issued yet: returns `primeiroLivroNumero` (e.g., 1 -> '001').
 * - After the 1st book is issued: strictly returns `max(issued) + 1` (e.g., 2 -> '002', 3 -> '003').
 */
export const getNextSequentialBookNumber = (
  registry?: Partial<ClientBookNumberingRegistry> | null,
): number => {
  const norm = normalizeBookRegistry(registry);
  if (norm.livrosEmitidos.length === 0) {
    return norm.primeiroLivroNumero;
  }
  const highest = norm.livrosEmitidos.reduce(
    (max, item) => Math.max(max, item.numero),
    norm.primeiroLivroNumero - 1,
  );
  return highest + 1;
};

export const getNextSequentialBookNumberFormatted = (
  registry?: Partial<ClientBookNumberingRegistry> | null,
): string => formatBookNumber(getNextSequentialBookNumber(registry));

/**
 * Suggests the next exercise date range [startDate, endDate] based on the last issued book.
 * If the last book ended in 2026-12-31, suggests 2027-01-01 to 2027-12-31.
 */
export const suggestNextBookExerciseRange = (
  registry?: Partial<ClientBookNumberingRegistry> | null,
  fallbackYear?: number,
): { exercicioInicio: string; exercicioFim: string } => {
  const norm = normalizeBookRegistry(registry);
  const yearFallback = fallbackYear || Number(todayIso().slice(0, 4));
  if (norm.livrosEmitidos.length === 0) {
    return {
      exercicioInicio: `${yearFallback}-01-01`,
      exercicioFim: `${yearFallback}-12-31`,
    };
  }
  const lastBook = norm.livrosEmitidos[norm.livrosEmitidos.length - 1];
  const lastEndYear = Number((lastBook.exercicioFim || '').slice(0, 4));
  const nextYear = Number.isFinite(lastEndYear) && lastEndYear >= 2000 ? lastEndYear + 1 : yearFallback + 1;
  return {
    exercicioInicio: `${nextYear}-01-01`,
    exercicioFim: `${nextYear}-12-31`,
  };
};

/**
 * Updates occurrences of `nº XXX` inside opening/closing term text when a book is renumbered.
 */
const replaceBookNumberInTermText = (
  text: string,
  oldFormatted: string,
  newFormatted: string,
): string => {
  if (!text || oldFormatted === newFormatted) return text;
  const escapedOld = oldFormatted.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return text.replace(new RegExp(`(nº\\s*)${escapedOld}\\b`, 'gi'), `$1${newFormatted}`);
};

export interface RegisterIssuedBookInput {
  id?: string;
  tipo: OfficialBookKind;
  titulo?: string;
  exercicioInicio: string;
  exercicioFim: string;
  totalFolhas?: number;
  emitidoEm?: string;
  origem: 'encerramento' | 'emissao_pdf' | 'manual';
  textoAbertura?: string;
  textoEncerramento?: string;
  nire?: string;
  juntaComercial?: string;
  /** When true, always issues a brand-new sequential number even if dates overlap */
  forceNewSequence?: boolean;
}

/**
 * Registers an issued/closed official accounting book in the sequential registry.
 * Smart deduplication: re-issuing the exact same book type + exercise range updates its
 * metadata/folhas/terms in place instead of skipping a book number, unless `forceNewSequence` is true.
 */
export const registerIssuedBook = (
  registry: Partial<ClientBookNumberingRegistry> | undefined,
  input: RegisterIssuedBookInput,
): {
  registry: ClientBookNumberingRegistry;
  book: IssuedAccountingBookRecord;
  isNew: boolean;
} => {
  const norm = normalizeBookRegistry(registry);
  const issuedDate = input.emitidoEm || todayIso();
  const totalFolhas = Math.max(1, Math.floor(Number(input.totalFolhas) || 4));
  const titulo = (input.titulo || OFFICIAL_BOOK_KIND_LABELS[input.tipo]).trim();

  if (!input.forceNewSequence) {
    const existingIdx = norm.livrosEmitidos.findIndex(
      (b) =>
        b.tipo === input.tipo &&
        b.exercicioInicio === input.exercicioInicio &&
        b.exercicioFim === input.exercicioFim,
    );

    if (existingIdx >= 0) {
      const existing = norm.livrosEmitidos[existingIdx];
      const updatedBook: IssuedAccountingBookRecord = {
        ...existing,
        titulo,
        totalFolhas,
        emitidoEm: issuedDate,
        origem: input.origem,
        textoAbertura: input.textoAbertura ?? existing.textoAbertura,
        textoEncerramento: input.textoEncerramento ?? existing.textoEncerramento,
        nire: input.nire ?? existing.nire,
        juntaComercial: input.juntaComercial ?? existing.juntaComercial,
      };
      const nextList = norm.livrosEmitidos.map((item, idx) =>
        idx === existingIdx ? updatedBook : item,
      );
      return {
        registry: {
          ...norm,
          livrosEmitidos: nextList,
        },
        book: updatedBook,
        isNew: false,
      };
    }
  }

  const nextNum = getNextSequentialBookNumber(norm);
  const nextFormatted = formatBookNumber(nextNum);
  const createdBook: IssuedAccountingBookRecord = {
    id: input.id || `book-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    numero: nextNum,
    numeroFormatado: nextFormatted,
    ordemNaSequencia: norm.livrosEmitidos.length,
    tipo: input.tipo,
    titulo,
    exercicioInicio: input.exercicioInicio,
    exercicioFim: input.exercicioFim,
    totalFolhas,
    emitidoEm: issuedDate,
    origem: input.origem,
    textoAbertura: input.textoAbertura || '',
    textoEncerramento: input.textoEncerramento || '',
    nire: input.nire,
    juntaComercial: input.juntaComercial,
  };

  return {
    registry: {
      ...norm,
      livrosEmitidos: [...norm.livrosEmitidos, createdBook],
    },
    book: createdBook,
    isNew: true,
  };
};

export interface UpdateFirstBookInput {
  primeiroLivroNumero: number | string;
  controleAutomatico?: boolean;
  tituloLivro?: string;
  exercicioInicio?: string;
  exercicioFim?: string;
  nire?: string;
  juntaComercial?: string;
  textoAbertura?: string;
  textoEncerramento?: string;
  totalFolhas?: number;
  editadoEm?: string;
}

/**
 * Edits the 1st book (its initial number, opening term, closing term, and legal registry data)
 * and automatically re-sequences every subsequent book (`primeiroLivroNumero + index`)
 * so the sequence remains 100% continuous without manual fixes.
 */
export const updateFirstBookAndResequence = (
  registry: Partial<ClientBookNumberingRegistry> | undefined,
  updates: UpdateFirstBookInput,
): ClientBookNumberingRegistry => {
  const norm = normalizeBookRegistry(registry);
  const newFirstNum = parseBookNumber(updates.primeiroLivroNumero, norm.primeiroLivroNumero);
  const nextAuto =
    typeof updates.controleAutomatico === 'boolean'
      ? updates.controleAutomatico
      : norm.controleAutomatico;

  const resequenced = norm.livrosEmitidos.map((book, idx) => {
    const oldFormatted = book.numeroFormatado || formatBookNumber(book.numero);
    const newNumber = newFirstNum + idx;
    const newFormatted = formatBookNumber(newNumber);

    if (idx === 0) {
      const nextAbertura =
        updates.textoAbertura !== undefined
          ? replaceBookNumberInTermText(updates.textoAbertura, oldFormatted, newFormatted)
          : replaceBookNumberInTermText(book.textoAbertura, oldFormatted, newFormatted);
      const nextEncerramento =
        updates.textoEncerramento !== undefined
          ? replaceBookNumberInTermText(updates.textoEncerramento, oldFormatted, newFormatted)
          : replaceBookNumberInTermText(book.textoEncerramento, oldFormatted, newFormatted);

      return {
        ...book,
        ordemNaSequencia: 0,
        numero: newNumber,
        numeroFormatado: newFormatted,
        titulo: updates.tituloLivro?.trim() || book.titulo,
        exercicioInicio: updates.exercicioInicio || book.exercicioInicio,
        exercicioFim: updates.exercicioFim || book.exercicioFim,
        nire: updates.nire !== undefined ? updates.nire : book.nire,
        juntaComercial:
          updates.juntaComercial !== undefined ? updates.juntaComercial : book.juntaComercial,
        totalFolhas:
          updates.totalFolhas !== undefined
            ? Math.max(1, Math.floor(updates.totalFolhas))
            : book.totalFolhas,
        textoAbertura: nextAbertura,
        textoEncerramento: nextEncerramento,
      };
    }

    // Subsequent books automatically follow in exact sequence!
    return {
      ...book,
      ordemNaSequencia: idx,
      numero: newNumber,
      numeroFormatado: newFormatted,
      nire: updates.nire !== undefined && !book.nire ? updates.nire : book.nire,
      juntaComercial:
        updates.juntaComercial !== undefined && !book.juntaComercial
          ? updates.juntaComercial
          : book.juntaComercial,
      textoAbertura: replaceBookNumberInTermText(book.textoAbertura, oldFormatted, newFormatted),
      textoEncerramento: replaceBookNumberInTermText(
        book.textoEncerramento,
        oldFormatted,
        newFormatted,
      ),
    };
  });

  return {
    primeiroLivroNumero: newFirstNum,
    controleAutomatico: nextAuto,
    primeiroLivroEditadoEm: updates.editadoEm || todayIso(),
    livrosEmitidos: resequenced,
  };
};

/**
 * Resolves the effective BalanceBookTerms automatically synchronized with the sequential
 * book registry. Guarantees PDFs (Diário, Balanço, Balanço de Abertura) and SPED ECD I030
 * always carry the active automatic sequential number without manual edits.
 */
export const resolveBookTermsWithSequence = (
  baseTerms: BalanceBookTerms,
  registry: Partial<ClientBookNumberingRegistry> | undefined,
  client: Client,
): BalanceBookTerms => {
  const norm = normalizeBookRegistry(registry, parseBookNumber(baseTerms.livroNumero, 1));
  if (!norm.controleAutomatico) {
    return baseTerms;
  }

  // If a matching exercise book already exists in the sequence, preserve its assigned number;
  // otherwise use the next sequential number automatically.
  const matching = norm.livrosEmitidos.find(
    (b) =>
      b.exercicioInicio === baseTerms.exercicioInicio &&
      b.exercicioFim === baseTerms.exercicioFim,
  );
  const effectiveNum = matching ? matching.numero : getNextSequentialBookNumber(norm);
  const effectiveFormatted = formatBookNumber(effectiveNum);

  const oldFormatted = formatBookNumber(parseBookNumber(baseTerms.livroNumero, 1));
  const mergedBase: BalanceBookTerms = {
    ...baseTerms,
    livroNumero: effectiveFormatted,
  };

  if (matching) {
    return {
      ...mergedBase,
      textoAbertura:
        matching.textoAbertura ||
        replaceBookNumberInTermText(baseTerms.textoAbertura, oldFormatted, effectiveFormatted) ||
        generateOpeningTermText(mergedBase, client, mergedBase.totalFolhas),
      textoEncerramento:
        matching.textoEncerramento ||
        replaceBookNumberInTermText(baseTerms.textoEncerramento, oldFormatted, effectiveFormatted) ||
        generateClosingTermText(mergedBase, client, mergedBase.totalFolhas),
    };
  }

  return {
    ...mergedBase,
    textoAbertura: baseTerms.textoAbertura
      ? replaceBookNumberInTermText(baseTerms.textoAbertura, oldFormatted, effectiveFormatted)
      : generateOpeningTermText(mergedBase, client, mergedBase.totalFolhas),
    textoEncerramento: baseTerms.textoEncerramento
      ? replaceBookNumberInTermText(baseTerms.textoEncerramento, oldFormatted, effectiveFormatted)
      : generateClosingTermText(mergedBase, client, mergedBase.totalFolhas),
  };
};

/**
 * Preview string showing how the sequence will look when editing the 1st book number.
 * Example: '005 → 006 → 007 (próximo)'
 */
export const formatSequencePreview = (
  firstBookNumber: number | string,
  issuedCount: number,
): string => {
  const start = parseBookNumber(firstBookNumber, 1);
  const count = Math.max(0, Math.floor(issuedCount));
  if (count === 0) {
    return `${formatBookNumber(start)} (1º livro) → ${formatBookNumber(start + 1)} → ${formatBookNumber(start + 2)}`;
  }
  const previewNums: string[] = [];
  const visibleIssued = Math.min(count, 3);
  for (let i = 0; i < visibleIssued; i += 1) {
    previewNums.push(formatBookNumber(start + i));
  }
  if (count > 3) {
    previewNums.push('...');
    previewNums.push(formatBookNumber(start + count - 1));
  }
  previewNums.push(`${formatBookNumber(start + count)} (próximo)`);
  return previewNums.join(' → ');
};
