import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Briefcase,
  Building2,
  FileText,
  Mic,
  MicOff,
  Receipt,
  ScrollText,
  Search,
  Square,
  Users,
  X,
} from 'lucide-react';
import { AppState } from '../types/apex';
import {
  GlobalSearchFilter,
  GlobalSearchResult,
  SearchCategory,
  searchAcrossApp,
} from '../utils/globalSearch';
import {
  BrowserSpeechRecognition,
  extractTranscriptFromSpeechEvent,
  getSpeechRecognitionConstructor,
  isVoiceSearchSupported,
  mapSpeechRecognitionError,
  parseVoiceSearchCommand,
} from '../utils/voiceSearch';

interface GlobalSearchBarProps {
  state: AppState;
  activeClientId?: string;
  activeClientName?: string;
  onClearActiveClient?: () => void;
  onSelectResult: (result: GlobalSearchResult) => void;
  variant?: 'default' | 'navy';
}

const CATEGORY_ICON: Record<SearchCategory, typeof Building2> = {
  cliente: Building2,
  contrato: ScrollText,
  documento: FileText,
  lancamento: Receipt,
  rh: Briefcase,
  usuario: Users,
};

const QUICK_FILTERS: Array<{ id: GlobalSearchFilter; label: string }> = [
  { id: 'todos', label: 'Todos' },
  { id: 'cliente', label: 'Clientes' },
  { id: 'contrato', label: 'Contratos' },
  { id: 'usuario', label: 'Usuários' },
  { id: 'documento', label: 'Docs' },
];

export function GlobalSearchBar({
  state,
  activeClientId,
  activeClientName,
  onClearActiveClient,
  onSelectResult,
  variant = 'default',
}: GlobalSearchBarProps) {
  const [query, setQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<GlobalSearchFilter>('todos');
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);

  // Voice capture states (Web Speech API)
  const [voiceSupported] = useState<boolean>(() => isVoiceSearchSupported());
  const [isListening, setIsListening] = useState(false);
  const [interimTranscript, setInterimTranscript] = useState('');
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [voiceCommandNotice, setVoiceCommandNotice] = useState<string | null>(null);

  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const recognitionRef = useRef<BrowserSpeechRecognition | null>(null);

  const stopVoiceRecognition = useCallback((abort = false) => {
    const rec = recognitionRef.current;
    if (rec) {
      recognitionRef.current = null;
      rec.onstart = null;
      rec.onresult = null;
      rec.onerror = null;
      rec.onend = null;
      try {
        if (abort) {
          rec.abort();
        } else {
          rec.stop();
        }
      } catch {
        // Ignore browser state errors when recognition already stopped
      }
    }
    setIsListening(false);
    setInterimTranscript('');
  }, []);

  const startVoiceRecognition = useCallback(() => {
    setVoiceError(null);
    setVoiceCommandNotice(null);

    const SpeechRecognitionCtor = getSpeechRecognitionConstructor();
    if (!SpeechRecognitionCtor) {
      setVoiceError(mapSpeechRecognitionError('unsupported'));
      setOpen(true);
      return;
    }

    // Stop any previous recognition session cleanly before starting a new one
    stopVoiceRecognition(true);

    try {
      const recognition = new SpeechRecognitionCtor();
      recognition.lang = 'pt-BR';
      recognition.continuous = false;
      recognition.interimResults = true;
      recognition.maxAlternatives = 1;

      recognition.onstart = () => {
        setIsListening(true);
        setVoiceError(null);
        setInterimTranscript('');
        setOpen(true);
      };

      recognition.onresult = (event) => {
        const { finalTranscript, interimTranscript: interim, combinedTranscript } =
          extractTranscriptFromSpeechEvent(event);

        if (interim) {
          setInterimTranscript(interim);
        }

        const candidate = finalTranscript || combinedTranscript;
        if (!candidate) return;

        const parsed = parseVoiceSearchCommand(candidate);

        if (parsed.action === 'clear') {
          setQuery('');
          setCategoryFilter('todos');
          setInterimTranscript('');
          setVoiceCommandNotice('Busca limpa por comando de voz.');
          return;
        }

        if (parsed.query) {
          setQuery(parsed.query);
          setOpen(true);
        }

        if (parsed.categoryFilter) {
          setCategoryFilter(parsed.categoryFilter);
        }

        if (finalTranscript) {
          setInterimTranscript('');
          setVoiceCommandNotice(
            parsed.categoryLabel
              ? `Voz reconhecida · Filtro: ${parsed.categoryLabel}`
              : 'Pesquisa por voz aplicada',
          );
          inputRef.current?.focus();
        }
      };

      recognition.onerror = (event) => {
        const message = mapSpeechRecognitionError(event?.error || 'unknown');
        recognitionRef.current = null;
        setIsListening(false);
        setInterimTranscript('');
        if (message) {
          setVoiceError(message);
          setOpen(true);
        }
      };

      recognition.onend = () => {
        recognitionRef.current = null;
        setIsListening(false);
        setInterimTranscript('');
      };

      recognitionRef.current = recognition;
      setIsListening(true);
      setOpen(true);
      recognition.start();
    } catch {
      recognitionRef.current = null;
      setIsListening(false);
      setVoiceError(mapSpeechRecognitionError('unknown'));
      setOpen(true);
    }
  }, [stopVoiceRecognition]);

  const handleToggleVoice = () => {
    if (isListening) {
      stopVoiceRecognition(false);
    } else {
      startVoiceRecognition();
    }
  };

  useEffect(() => {
    return () => {
      stopVoiceRecognition(true);
    };
  }, [stopVoiceRecognition]);

  const allMatches = useMemo(
    () => searchAcrossApp(state, query, 40, activeClientId, 'todos'),
    [state, query, activeClientId],
  );

  const results = useMemo(
    () => searchAcrossApp(state, query, 14, activeClientId, categoryFilter),
    [state, query, activeClientId, categoryFilter],
  );

  const countsByFilter = useMemo(() => {
    const counts: Record<GlobalSearchFilter, number> = {
      todos: allMatches.length,
      cliente: 0,
      contrato: 0,
      documento: 0,
      lancamento: 0,
      rh: 0,
      usuario: 0,
    };
    for (const item of allMatches) {
      counts[item.category] = (counts[item.category] || 0) + 1;
    }
    return counts;
  }, [allMatches]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query, categoryFilter, activeClientId]);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
        if (recognitionRef.current) {
          stopVoiceRecognition(true);
        }
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        inputRef.current?.focus();
        setOpen(true);
      } else if (e.key === 'Escape') {
        if (recognitionRef.current) {
          stopVoiceRecognition(true);
        }
        setVoiceError(null);
        setOpen(false);
        inputRef.current?.blur();
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKey);
    };
  }, [stopVoiceRecognition]);

  const handleChoose = (item: GlobalSearchResult) => {
    stopVoiceRecognition(true);
    onSelectResult(item);
    setOpen(false);
    setQuery('');
    setCategoryFilter('todos');
    setVoiceError(null);
    setVoiceCommandNotice(null);
  };

  const handleInputKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (!open || results.length === 0) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex((prev) => (prev + 1) % results.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((prev) => (prev - 1 + results.length) % results.length);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const target = results[activeIndex] || results[0];
      if (target) handleChoose(target);
    }
  };

  const hasSearchResultsView = query.trim().length >= 2;
  const showDropdown = open && (hasSearchResultsView || isListening || Boolean(voiceError));

  const placeholder = isListening
    ? 'Ouvindo comando de voz (pt-BR)...'
    : activeClientName
      ? `Buscar em ${activeClientName}...`
      : 'Buscar código, cliente ou usuário...';

  return (
    <div ref={containerRef} className="relative flex-1 max-w-md min-w-[180px]">
      <div className="relative flex items-center">
        <Search
          className={`h-4 w-4 absolute left-3 pointer-events-none ${
            variant === 'navy'
              ? 'text-slate-400 dark:text-slate-400'
              : 'text-slate-400 dark:text-slate-400'
          }`}
          aria-hidden="true"
        />
        <input
          ref={inputRef}
          type="text"
          role="combobox"
          aria-expanded={showDropdown}
          aria-controls="apex-global-search-results"
          aria-autocomplete="list"
          aria-label="Busca global de clientes, contratos e documentos"
          value={query}
          onFocus={() => setOpen(true)}
          onKeyDown={handleInputKeyDown}
          onChange={(e) => {
            setQuery(e.target.value);
            setVoiceError(null);
            setVoiceCommandNotice(null);
            setOpen(true);
          }}
          placeholder={placeholder}
          className={`w-full rounded-xl border bg-slate-100/80 dark:bg-[#0B1120] pl-9 pr-24 py-1.5 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:bg-white dark:focus:bg-[#0F172A] focus:outline-none focus:ring-2 transition ${
            isListening
              ? 'border-rose-500/70 ring-2 ring-rose-500/30'
              : 'border-slate-200 dark:border-slate-700/80 focus:ring-blue-500/25 focus:border-blue-500 dark:focus:border-sky-400'
          }`}
        />

        <div className="absolute right-1.5 flex items-center gap-1">
          {query && (
            <button
              type="button"
              aria-label="Limpar busca global"
              onClick={() => {
                setQuery('');
                setCategoryFilter('todos');
                setVoiceError(null);
                setVoiceCommandNotice(null);
                inputRef.current?.focus();
              }}
              className="p-1 rounded-lg transition cursor-pointer text-slate-400 hover:text-slate-800 dark:hover:text-white hover:bg-slate-200/70 dark:hover:bg-white/10"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          )}

          <button
            type="button"
            onClick={handleToggleVoice}
            data-testid="global-search-voice-btn"
            data-voice-supported={voiceSupported ? 'true' : 'false'}
            data-voice-listening={isListening ? 'true' : 'false'}
            aria-label={isListening ? 'Parar captura de voz' : 'Pesquisar por voz'}
            aria-pressed={isListening}
            title={
              isListening
                ? 'Parar captura de voz'
                : voiceSupported
                  ? 'Pesquisar clientes ou documentos por voz (pt-BR)'
                  : 'Reconhecimento de voz indisponível neste navegador'
            }
            className={`inline-flex items-center justify-center h-7 w-7 rounded-lg border transition cursor-pointer ${
              isListening
                ? 'border-rose-400/70 bg-rose-500/15 text-rose-600 dark:text-rose-300 hover:bg-rose-500/25'
                : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-200/70 dark:hover:bg-white/10'
            }`}
          >
            {isListening ? (
              <Square className="h-3 w-3 fill-current" aria-hidden="true" />
            ) : voiceSupported ? (
              <Mic className="h-3.5 w-3.5" aria-hidden="true" />
            ) : (
              <MicOff className="h-3.5 w-3.5 opacity-70" aria-hidden="true" />
            )}
          </button>

          {!query && !isListening && (
            <kbd className="hidden md:inline-flex items-center rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800/80 px-1.5 py-0.5 text-[10px] font-bold font-mono-num text-slate-500 dark:text-slate-400 pointer-events-none select-none">
              Ctrl+K
            </kbd>
          )}
        </div>
      </div>

      {showDropdown && (
        <div
          id="apex-global-search-results"
          role="listbox"
          aria-label="Resultados da busca global"
          className="absolute left-0 right-0 mt-1.5 z-50 rounded-xl border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-[#111B2E] shadow-xl overflow-hidden max-h-[460px] flex flex-col"
        >
          {/* Live Voice Listening Panel */}
          {isListening && (
            <div
              role="status"
              aria-live="polite"
              data-testid="global-search-voice-status"
              className="px-3.5 py-3 border-b border-rose-200 dark:border-rose-500/30 bg-rose-50/90 dark:bg-rose-950/35 flex items-start justify-between gap-3"
            >
              <div className="flex items-start gap-2.5 min-w-0">
                <span className="mt-0.5 h-7 w-7 rounded-lg bg-rose-500/15 text-rose-600 dark:text-rose-300 flex items-center justify-center shrink-0">
                  <Mic className="h-3.5 w-3.5" aria-hidden="true" />
                </span>
                <div className="min-w-0">
                  <div className="text-xs font-bold text-rose-700 dark:text-rose-200">
                    Ouvindo comando de voz (pt-BR)...
                  </div>
                  <div
                    data-testid="global-search-voice-interim"
                    className="text-xs text-[#334155] dark:text-[#CBD5E1] mt-0.5 truncate"
                  >
                    {interimTranscript
                      ? `“${interimTranscript}”`
                      : 'Diga ex: "cliente Empresa Modelo" ou "documento alvará"'}
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => stopVoiceRecognition(false)}
                className="shrink-0 rounded-lg border border-rose-300 dark:border-rose-500/40 bg-white dark:bg-rose-950/60 px-2.5 py-1 text-[11px] font-bold text-rose-700 dark:text-rose-200 hover:bg-rose-100 dark:hover:bg-rose-900/50 transition cursor-pointer whitespace-nowrap"
              >
                Parar
              </button>
            </div>
          )}

          {/* Voice Error Alert */}
          {voiceError && !isListening && (
            <div
              role="alert"
              data-testid="global-search-voice-error"
              className="px-3.5 py-2.5 border-b border-amber-200 dark:border-amber-500/30 bg-amber-50/95 dark:bg-amber-950/35 flex items-start justify-between gap-2.5"
            >
              <div className="flex items-start gap-2 min-w-0">
                <AlertCircle
                  className="h-4 w-4 text-amber-600 dark:text-amber-300 shrink-0 mt-0.5"
                  aria-hidden="true"
                />
                <div className="text-xs text-amber-900 dark:text-amber-100 leading-snug">
                  {voiceError}
                </div>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                {voiceSupported && (
                  <button
                    type="button"
                    onClick={startVoiceRecognition}
                    className="rounded-lg border border-amber-300 dark:border-amber-500/40 px-2 py-1 text-[11px] font-bold text-amber-900 dark:text-amber-100 hover:bg-amber-100 dark:hover:bg-amber-900/40 transition cursor-pointer whitespace-nowrap"
                  >
                    Tentar novamente
                  </button>
                )}
                <button
                  type="button"
                  aria-label="Fechar aviso de voz"
                  onClick={() => setVoiceError(null)}
                  className="p-1 rounded-md text-amber-700 dark:text-amber-300 hover:bg-amber-100 dark:hover:bg-amber-900/40 cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
            </div>
          )}

          {/* Voice Command Confirmation Strip */}
          {voiceCommandNotice && !isListening && hasSearchResultsView && (
            <div
              data-testid="global-search-voice-notice"
              className="px-3.5 py-1.5 border-b border-[#E2EAF2] dark:border-[#1B3548] bg-[#EEF8F6] dark:bg-[#0A252A] flex items-center justify-between gap-2 text-[11px]"
            >
              <span className="font-semibold text-[#0D6B68] dark:text-[#5EEAD4] truncate">
                {voiceCommandNotice}
              </span>
              {categoryFilter !== 'todos' && (
                <button
                  type="button"
                  onClick={() => setCategoryFilter('todos')}
                  className="font-bold text-[#09233B] dark:text-[#BAE6FD] hover:underline shrink-0 cursor-pointer whitespace-nowrap"
                >
                  Mostrar todos
                </button>
              )}
            </div>
          )}

          {hasSearchResultsView && (
            <>
              {/* Quick category tabs */}
              <div
                role="group"
                aria-label="Filtrar busca por categoria"
                className="px-2.5 py-2 border-b border-[#E2EAF2] dark:border-[#1B3548] bg-[#F7FAFC] dark:bg-[#081523] flex flex-wrap items-center gap-1"
              >
                {QUICK_FILTERS.map((f) => {
                  const active = categoryFilter === f.id;
                  const count = countsByFilter[f.id] || 0;
                  return (
                    <button
                      key={f.id}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setCategoryFilter(f.id)}
                      className={`rounded-lg px-2 py-1 text-[11px] font-bold transition cursor-pointer whitespace-nowrap ${
                        active
                          ? 'bg-[#09233B] dark:bg-[#0F766E] text-white'
                          : 'text-[#4B5A73] dark:text-[#98BDCB] hover:bg-[#E8EFF6] dark:hover:bg-[#132B42]'
                      }`}
                    >
                      {f.label}{' '}
                      <span className="font-mono-num opacity-80">({count})</span>
                    </button>
                  );
                })}
              </div>

              {activeClientId && activeClientName && (
                <div className="px-3.5 py-2 border-b border-[#E2EAF2] dark:border-[#1B3548] bg-[#F1F7FA] dark:bg-[#0A1E30] flex items-center justify-between gap-2 text-[11px]">
                  <span className="text-[#4B5A73] dark:text-[#A5C3D4] truncate">
                    Filtrando somente:{' '}
                    <strong className="text-[#071B2C] dark:text-[#EDF4F8]">
                      {activeClientName}
                    </strong>
                  </span>
                  {onClearActiveClient && (
                    <button
                      type="button"
                      onClick={onClearActiveClient}
                      className="font-bold text-[#0D7B7B] dark:text-[#5EEAD4] hover:underline shrink-0 cursor-pointer"
                    >
                      Ver todas
                    </button>
                  )}
                </div>
              )}

              <div className="overflow-y-auto flex-1">
                {results.length ? (
                  <div className="divide-y divide-[#E6EDF4] dark:divide-[#173044]">
                    {results.map((item, idx) => {
                      const Icon = CATEGORY_ICON[item.category];
                      const isHighlighted = idx === activeIndex;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          role="option"
                          aria-selected={isHighlighted}
                          onMouseEnter={() => setActiveIndex(idx)}
                          onClick={() => handleChoose(item)}
                          className={`w-full px-3.5 py-2.5 flex items-center justify-between gap-3 text-left transition cursor-pointer ${
                            isHighlighted
                              ? 'bg-[#EDF5FA] dark:bg-[#122A40]'
                              : 'hover:bg-[#F4F8FB] dark:hover:bg-[#10253A]'
                          }`}
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <span className="h-7 w-7 rounded-lg bg-[#E6F2F4] dark:bg-[#103044] text-[#09233B] dark:text-[#5EEAD4] flex items-center justify-center shrink-0">
                              <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                            </span>
                            <div className="min-w-0">
                              <div className="text-sm font-bold truncate text-[#071B2C] dark:text-[#EDF4F8]">
                                {item.title}
                              </div>
                              <div className="text-xs text-[#4B5A73] dark:text-[#9AB7C9] truncate">
                                {item.subtitle}
                              </div>
                            </div>
                          </div>
                          <span className="text-[11px] font-bold text-[#0D7B7B] dark:text-[#5EEAD4] shrink-0 whitespace-nowrap">
                            {item.badge}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <div className="p-4 text-center text-xs text-[#4B5A73] dark:text-[#9AB7C9]">
                    {activeClientName
                      ? `Nenhum registro encontrado em "${activeClientName}" para “${query}”.`
                      : `Nenhum cliente, contrato ou documento encontrado para “${query}”.`}
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}
