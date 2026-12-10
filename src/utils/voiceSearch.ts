import type { GlobalSearchFilter } from './globalSearch';

export interface BrowserSpeechRecognitionAlternative {
  readonly transcript: string;
  readonly confidence: number;
}

export interface BrowserSpeechRecognitionResult {
  readonly isFinal: boolean;
  readonly length: number;
  [index: number]: BrowserSpeechRecognitionAlternative;
}

export interface BrowserSpeechRecognitionResultList {
  readonly length: number;
  [index: number]: BrowserSpeechRecognitionResult;
}

export interface BrowserSpeechRecognitionEvent {
  readonly resultIndex: number;
  readonly results: BrowserSpeechRecognitionResultList;
}

export interface BrowserSpeechRecognitionErrorEvent {
  readonly error: string;
  readonly message?: string;
}

export interface BrowserSpeechRecognition {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  onstart: (() => void) | null;
  onend: (() => void) | null;
  onaudiostart?: (() => void) | null;
  onspeechstart?: (() => void) | null;
  onresult: ((event: BrowserSpeechRecognitionEvent) => void) | null;
  onerror: ((event: BrowserSpeechRecognitionErrorEvent) => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

export type BrowserSpeechRecognitionConstructor = new () => BrowserSpeechRecognition;

export interface SpeechRecognitionWindowLike {
  SpeechRecognition?: BrowserSpeechRecognitionConstructor;
  webkitSpeechRecognition?: BrowserSpeechRecognitionConstructor;
}

export interface ParsedVoiceSearchCommand {
  action: 'search' | 'clear';
  query: string;
  categoryFilter: GlobalSearchFilter | null;
  categoryLabel: string | null;
  rawTranscript: string;
}

export function getSpeechRecognitionConstructor(
  win: SpeechRecognitionWindowLike | undefined = typeof window !== 'undefined'
    ? (window as unknown as SpeechRecognitionWindowLike)
    : undefined,
): BrowserSpeechRecognitionConstructor | null {
  if (!win) return null;
  return win.SpeechRecognition || win.webkitSpeechRecognition || null;
}

export function isVoiceSearchSupported(
  win: SpeechRecognitionWindowLike | undefined = typeof window !== 'undefined'
    ? (window as unknown as SpeechRecognitionWindowLike)
    : undefined,
): boolean {
  return getSpeechRecognitionConstructor(win) !== null;
}

function normalizeForCommandMatch(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

export function cleanVoiceTranscript(raw: string): string {
  return raw
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^[.,;:!?¿¡"'«»\s]+/, '')
    .replace(/[.,;:!?]+$/, '')
    .trim();
}

const CLEAR_COMMANDS = new Set([
  'limpar',
  'limpar busca',
  'limpar pesquisa',
  'apagar busca',
  'apagar pesquisa',
  'cancelar busca',
]);

const LEADING_VERB_PATTERN =
  /^(?:(?:por favor\s+)?(?:buscar|pesquisar|procurar|encontrar|abrir|mostrar|ver|filtrar)\s+(?:por\s+|pelo\s+|pela\s+|os\s+|as\s+|o\s+|a\s+)?)/i;

const CATEGORY_RULES: Array<{
  filter: GlobalSearchFilter;
  label: string;
  pattern: RegExp;
}> = [
  {
    filter: 'cliente',
    label: 'Clientes',
    pattern:
      /^(?:clientes?|empresas?)\b(?:\s+(?:chamado|chamada|com nome|de|do|da)\b)?\s*/i,
  },
  {
    filter: 'documento',
    label: 'Documentos',
    pattern:
      /^(?:documentos?|arquivos?|pastas?|pdfs?)\b(?:\s+(?:de|do|da)\b)?\s*/i,
  },
  {
    filter: 'contrato',
    label: 'Contratos',
    pattern: /^(?:contratos?|planos?)\b(?:\s+(?:de|do|da)\b)?\s*/i,
  },
];

/**
 * Parses a natural Portuguese voice transcript into a clean search query
 * and optional category filter (e.g., "Buscar cliente Empresa Modelo." ->
 * query "Empresa Modelo", filter "cliente").
 */
export function parseVoiceSearchCommand(
  rawTranscript: string,
): ParsedVoiceSearchCommand {
  const cleaned = cleanVoiceTranscript(rawTranscript);
  const norm = normalizeForCommandMatch(cleaned);

  if (!cleaned) {
    return {
      action: 'search',
      query: '',
      categoryFilter: null,
      categoryLabel: null,
      rawTranscript,
    };
  }

  if (CLEAR_COMMANDS.has(norm)) {
    return {
      action: 'clear',
      query: '',
      categoryFilter: 'todos',
      categoryLabel: null,
      rawTranscript,
    };
  }

  // Strip optional polite/action leading verb ("buscar ", "pesquisar ", "abrir ")
  let remainder = cleaned.replace(LEADING_VERB_PATTERN, '').trim();
  if (!remainder) remainder = cleaned;

  let matchedFilter: GlobalSearchFilter | null = null;
  let matchedLabel: string | null = null;

  for (const rule of CATEGORY_RULES) {
    const normRemainder = normalizeForCommandMatch(remainder);
    const match = normRemainder.match(rule.pattern);
    if (match) {
      const stripped = remainder.slice(match[0].length).trim();
      matchedFilter = rule.filter;
      matchedLabel = rule.label;
      // Only strip the category keyword if a meaningful search term remains after it
      if (stripped.length >= 2) {
        remainder = stripped;
      }
      break;
    }
  }

  return {
    action: 'search',
    query: cleanVoiceTranscript(remainder),
    categoryFilter: matchedFilter,
    categoryLabel: matchedLabel,
    rawTranscript,
  };
}

export function extractTranscriptFromSpeechEvent(
  event: BrowserSpeechRecognitionEvent,
): { finalTranscript: string; interimTranscript: string; combinedTranscript: string } {
  let finalTranscript = '';
  let interimTranscript = '';

  for (let i = 0; i < event.results.length; i += 1) {
    const result = event.results[i];
    const alternative = result?.[0];
    if (!alternative?.transcript) continue;
    if (result.isFinal) {
      finalTranscript += `${alternative.transcript} `;
    } else {
      interimTranscript += `${alternative.transcript} `;
    }
  }

  const finalClean = finalTranscript.trim();
  const interimClean = interimTranscript.trim();
  const combinedTranscript = [finalClean, interimClean].filter(Boolean).join(' ').trim();

  return {
    finalTranscript: finalClean,
    interimTranscript: interimClean,
    combinedTranscript,
  };
}

export function mapSpeechRecognitionError(errorCode: string): string {
  switch (errorCode) {
    case 'not-allowed':
    case 'service-not-allowed':
      return 'Permissão de microfone negada. Libere o acesso ao microfone no navegador para pesquisar por voz.';
    case 'audio-capture':
      return 'Nenhum microfone foi encontrado neste dispositivo.';
    case 'no-speech':
      return 'Nenhuma fala detectada. Fale próximo ao microfone e tente novamente.';
    case 'network':
      return 'Sem conexão com o serviço de reconhecimento de voz do navegador.';
    case 'aborted':
      return '';
    case 'unsupported':
      return 'Seu navegador não suporta reconhecimento de voz integrado (Web Speech API). Use Chrome ou Edge.';
    default:
      return 'Não foi possível concluir a captura de voz. Tente novamente.';
  }
}
