import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  AudioLines,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  GripHorizontal,
  Loader2,
  Maximize2,
  Mic,
  MicOff,
  Minimize2,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  Sparkles,
  Trash2,
  Wand2,
  X,
} from 'lucide-react';
import type {
  VoiceAppliedResult,
  VoiceFormContext,
  VoiceInterpretApiResponse,
  VoiceTurnMemory,
} from '../types/voiceForm';
import { validateAndApplyVoicePatches } from '../utils/voiceFormEngine';

interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: ArrayLike<{
    isFinal: boolean;
    0: { transcript: string };
  }>;
}

interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((ev: SpeechRecognitionEventLike) => void) | null;
  onerror: ((ev: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionLike;

function getBrowserSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return win.SpeechRecognition || win.webkitSpeechRecognition || null;
}

async function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Falha ao ler áudio gravado.'));
    reader.onload = () => {
      const str = typeof reader.result === 'string' ? reader.result : '';
      const comma = str.indexOf(',');
      resolve(comma >= 0 ? str.slice(comma + 1) : str);
    };
    reader.readAsDataURL(blob);
  });
}

function clampFloatingPosition(
  x: number,
  y: number,
  panelW: number,
  panelH: number,
): { x: number; y: number } {
  if (typeof window === 'undefined') return { x, y };
  const margin = 8;
  const maxX = Math.max(margin, window.innerWidth - panelW - margin);
  const maxY = Math.max(margin, window.innerHeight - Math.min(panelH, 120) - margin);
  return {
    x: Math.min(Math.max(margin, x), maxX),
    y: Math.min(Math.max(margin, y), maxY),
  };
}

function getDefaultFloatingPosition(panelWidth = 396, panelHeight = 500): { x: number; y: number } {
  if (typeof window === 'undefined') return { x: 24, y: 24 };
  // Dock cleanly to the right side so the center form/modal fields remain immediately visible!
  const preferredX = window.innerWidth - panelWidth - 20;
  const preferredY = Math.max(20, Math.min(84, window.innerHeight - panelHeight - 20));
  return clampFloatingPosition(preferredX, preferredY, panelWidth, panelHeight);
}

export interface VoiceFormButtonProps {
  /** Context describing the active module, operation, fields, options, current values, and system entities. */
  context: VoiceFormContext;
  /** Called with validated values to populate the active form without auto-saving. */
  onApplyValues: (result: VoiceAppliedResult) => void;
  /** Optional session key (e.g. editing record ID) to isolate memory strictly per operation. */
  sessionKey?: string;
  /** Optional compact styling for tight modal headers or toolbars. */
  compact?: boolean;
  /** Optional label override (defaults to "Criar com voz"). */
  label?: string;
  /** Disabled state when form is read-only. */
  disabled?: boolean;
  /** Optional notification callback. */
  onNotify?: (msg: string, isOk?: boolean) => void;
  /** Optional example prompt shown subtly in the voice modal for this module. */
  exampleHint?: string;
}

export function VoiceFormButton({
  context,
  onApplyValues,
  sessionKey,
  compact = false,
  label = 'Criar com voz',
  disabled = false,
  onNotify,
  exampleHint,
}: VoiceFormButtonProps) {
  const speechAvailable = Boolean(getBrowserSpeechRecognitionCtor());
  const [open, setOpen] = useState(false);
  const [minimized, setMinimized] = useState(false);
  const [showEmptyFieldsGuide, setShowEmptyFieldsGuide] = useState(false);
  const [position, setPosition] = useState<{ x: number; y: number }>(() =>
    getDefaultFloatingPosition(),
  );
  const [dragging, setDragging] = useState(false);
  const [portalTarget, setPortalTarget] = useState<HTMLElement | null>(null);

  const [recordingState, setRecordingState] = useState<'idle' | 'listening' | 'paused'>('idle');
  const [captureMode, setCaptureMode] = useState<'speech' | 'audio'>(() =>
    speechAvailable ? 'speech' : 'audio',
  );
  const [transcript, setTranscript] = useState('');
  const [interimText, setInterimText] = useState('');
  const [elapsedSec, setElapsedSec] = useState(0);
  const [transcribingAudio, setTranscribingAudio] = useState(false);
  const [interpreting, setInterpreting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [errorRetryable, setErrorRetryable] = useState(false);
  const [captureHint, setCaptureHint] = useState<string | null>(null);
  const [memory, setMemory] = useState<VoiceTurnMemory[]>([]);
  const [lastOutcome, setLastOutcome] = useState<{
    summary: string;
    appliedLabels: string[];
    missingRequired: Array<{ key: string; label: string; reason: string }>;
    clarifications: string[];
    rejectedNotes: string[];
  } | null>(null);

  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const dragOffsetRef = useRef<{ dx: number; dy: number } | null>(null);

  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const restartTimerRef = useRef<number | null>(null);
  const shouldKeepListeningRef = useRef(false);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const transcribeResolverRef = useRef<((text: string | null) => void) | null>(null);

  // Keep latest transcript synced in ref so stopping live capture never drops last spoken words
  const transcriptRef = useRef('');
  const interimRef = useRef('');
  useEffect(() => {
    transcriptRef.current = transcript;
  }, [transcript]);
  useEffect(() => {
    interimRef.current = interimText;
  }, [interimText]);

  // Strictly isolate operation memory per module + sessionKey (never leaks across documents/companies/modules)
  const isolatedKey = `${context.moduleId}::${sessionKey || 'default'}`;
  const prevIsolatedKeyRef = useRef(isolatedKey);
  useEffect(() => {
    if (prevIsolatedKeyRef.current !== isolatedKey) {
      prevIsolatedKeyRef.current = isolatedKey;
      setMemory([]);
      setTranscript('');
      setInterimText('');
      setLastOutcome(null);
      setErrorMsg(null);
      setErrorRetryable(false);
      setCaptureHint(null);
    }
  }, [isolatedKey]);

  // Keep floating panel inside viewport on browser resize
  useEffect(() => {
    if (!open) return;
    const handleResize = () => {
      const rect = panelRef.current?.getBoundingClientRect();
      const w = rect?.width || (minimized ? 310 : 396);
      const h = rect?.height || (minimized ? 56 : 500);
      setPosition((prev) => clampFloatingPosition(prev.x, prev.y, w, h));
    };
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, [open, minimized]);

  // Recording elapsed timer
  useEffect(() => {
    if (recordingState !== 'listening') return;
    const id = window.setInterval(() => setElapsedSec((s) => s + 1), 1000);
    return () => window.clearInterval(id);
  }, [recordingState]);

  // Compute currently empty fields from live form values so user knows what is still free to fill
  const emptyFields = useMemo(() => {
    const current = context.currentValues || {};
    return context.fields.filter((f) => {
      const v = current[f.key];
      if (v === undefined || v === null) return true;
      if (typeof v === 'string') return v.trim().length === 0;
      if (typeof v === 'number') return !Number.isFinite(v) || v === 0;
      return false;
    });
  }, [context.fields, context.currentValues]);

  const flushInterimIntoTranscript = () => {
    const pending = interimRef.current.trim();
    if (pending) {
      const merged = transcriptRef.current.trim()
        ? `${transcriptRef.current.trim()} ${pending}`
        : pending;
      transcriptRef.current = merged;
      interimRef.current = '';
      setTranscript(merged);
      setInterimText('');
      return merged;
    }
    return transcriptRef.current.trim();
  };

  const stopAllCapture = (discardAudio = false) => {
    shouldKeepListeningRef.current = false;
    if (restartTimerRef.current !== null) {
      window.clearTimeout(restartTimerRef.current);
      restartTimerRef.current = null;
    }
    if (recognitionRef.current) {
      try {
        recognitionRef.current.onend = null;
        recognitionRef.current.onerror = null;
        recognitionRef.current.stop();
      } catch {
        // ignore stop errors
      }
      recognitionRef.current = null;
    }
    flushInterimIntoTranscript();

    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      if (discardAudio) {
        audioChunksRef.current = [];
        mediaRecorderRef.current.onstop = null;
      }
      try {
        mediaRecorderRef.current.stop();
      } catch {
        // ignore
      }
    }
    if (discardAudio && mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((t) => t.stop());
      mediaStreamRef.current = null;
    }
    if (discardAudio && transcribeResolverRef.current) {
      const resolve = transcribeResolverRef.current;
      transcribeResolverRef.current = null;
      resolve(null);
    }
  };

  useEffect(() => {
    if (!open) {
      stopAllCapture(true);
      setRecordingState('idle');
    }
    return () => {
      stopAllCapture(true);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const handleOpenPanel = () => {
    const closestDialog = triggerRef.current?.closest('dialog') as HTMLElement | null;
    setPortalTarget(closestDialog || (typeof document !== 'undefined' ? document.body : null));
    setPosition(getDefaultFloatingPosition(396, 500));
    setMinimized(false);
    setErrorMsg(null);
    setErrorRetryable(false);
    setCaptureHint(null);
    setOpen(true);
  };

  const handleClosePanel = () => {
    stopAllCapture(true);
    setRecordingState('idle');
    setOpen(false);
  };

  // Drag handlers (PointerEvents support both desktop mouse & touch cleanly)
  const handleDragPointerDown = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      // Never initiate drag when clicking buttons inside the header
      if ((e.target as HTMLElement).closest('button')) return;
      e.preventDefault();
      e.stopPropagation();
      e.currentTarget.setPointerCapture(e.pointerId);
      dragOffsetRef.current = {
        dx: e.clientX - position.x,
        dy: e.clientY - position.y,
      };
      setDragging(true);
    },
    [position.x, position.y],
  );

  const handleDragPointerMove = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (!dragOffsetRef.current) return;
      e.preventDefault();
      const rect = panelRef.current?.getBoundingClientRect();
      const panelW = rect?.width || (minimized ? 310 : 396);
      const panelH = rect?.height || (minimized ? 56 : 500);
      const next = clampFloatingPosition(
        e.clientX - dragOffsetRef.current.dx,
        e.clientY - dragOffsetRef.current.dy,
        panelW,
        panelH,
      );
      setPosition(next);
    },
    [minimized],
  );

  const handleDragPointerUp = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragOffsetRef.current) return;
    dragOffsetRef.current = null;
    setDragging(false);
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // ignore if already released
    }
  }, []);

  const startAudioRecording = async () => {
    setErrorMsg(null);
    setErrorRetryable(false);
    setCaptureHint(null);
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      setErrorMsg(
        'Seu navegador não liberou acesso ao microfone. Você pode digitar o comando naturalmente na caixa de transcrição abaixo.',
      );
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      mediaStreamRef.current = stream;
      audioChunksRef.current = [];
      const mimeType =
        typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
          ? 'audio/webm;codecs=opus'
          : typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported('audio/webm')
            ? 'audio/webm'
            : typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported('audio/mp4')
              ? 'audio/mp4'
              : '';
      const recorder = mimeType
        ? new MediaRecorder(stream, { mimeType })
        : new MediaRecorder(stream);

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          audioChunksRef.current.push(ev.data);
        }
      };

      recorder.onstop = async () => {
        const chunks = audioChunksRef.current;
        audioChunksRef.current = [];
        if (mediaStreamRef.current) {
          mediaStreamRef.current.getTracks().forEach((t) => t.stop());
          mediaStreamRef.current = null;
        }
        const resolver = transcribeResolverRef.current;
        transcribeResolverRef.current = null;

        if (!chunks.length) {
          resolver?.(null);
          return;
        }
        const audioBlob = new Blob(chunks, { type: recorder.mimeType || 'audio/webm' });
        if (audioBlob.size < 400) {
          setCaptureHint('Gravação muito curta. Fale por alguns segundos e tente novamente.');
          resolver?.(null);
          return;
        }

        setTranscribingAudio(true);
        try {
          const audioBase64 = await blobToBase64(audioBlob);
          const res = await fetch('/api/voice-form/transcribe', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'X-Requested-With': 'apex-ui',
            },
            body: JSON.stringify({
              audioBase64,
              mimeType: audioBlob.type || 'audio/webm',
            }),
          });
          const data = (await res.json().catch(() => ({}))) as {
            ok?: boolean;
            transcript?: string;
            error?: string;
            retryable?: boolean;
          };
          if (!res.ok || !data.ok) {
            setErrorMsg(
              data.error ||
                `Não foi possível transcrever o áudio gravado (erro HTTP ${res.status}).`,
            );
            setErrorRetryable(Boolean(data.retryable));
            resolver?.(null);
            return;
          }
          const clean = (data.transcript || '').trim();
          if (clean) {
            const merged = transcriptRef.current.trim()
              ? `${transcriptRef.current.trim()} ${clean}`
              : clean;
            transcriptRef.current = merged;
            setTranscript(merged);
            resolver?.(merged);
          } else {
            setCaptureHint(
              'Nenhuma fala compreensível foi detectada no áudio. Fale mais próximo do microfone ou digite abaixo.',
            );
            resolver?.(null);
          }
        } catch {
          setErrorMsg('Erro de comunicação ao transcrever o áudio. Tente novamente.');
          setErrorRetryable(true);
          resolver?.(null);
        } finally {
          setTranscribingAudio(false);
        }
      };

      mediaRecorderRef.current = recorder;
      setCaptureMode('audio');
      setRecordingState('listening');
      recorder.start(250);
    } catch {
      setErrorMsg(
        'Não foi possível acessar o microfone. Verifique a permissão do navegador ou digite o comando na transcrição abaixo.',
      );
      setRecordingState('idle');
    }
  };

  const startSpeechRecognition = () => {
    const Ctor = getBrowserSpeechRecognitionCtor();
    if (!Ctor) {
      void startAudioRecording();
      return;
    }
    setErrorMsg(null);
    setErrorRetryable(false);
    setCaptureHint(null);
    setCaptureMode('speech');
    shouldKeepListeningRef.current = true;
    setRecordingState('listening');

    const rec = new Ctor();
    rec.lang = 'pt-BR';
    rec.continuous = true;
    rec.interimResults = true;

    rec.onresult = (event) => {
      setCaptureHint(null);
      let finalAdditions = '';
      let interimBuf = '';
      for (let i = event.resultIndex; i < event.results.length; i += 1) {
        const res = event.results[i];
        const piece = res[0]?.transcript || '';
        if (res.isFinal) {
          finalAdditions += `${piece.trim()} `;
        } else {
          interimBuf += piece;
        }
      }
      if (finalAdditions.trim()) {
        setTranscript((prev) => {
          const next = `${prev ? `${prev.trim()} ` : ''}${finalAdditions.trim()}`;
          transcriptRef.current = next;
          return next;
        });
      }
      interimRef.current = interimBuf;
      setInterimText(interimBuf);
    };

    rec.onerror = (ev) => {
      const code = ev?.error || '';
      if (code === 'not-allowed') {
        setErrorMsg(
          'Permissão do microfone negada no navegador. Libere o microfone na barra de endereço ou digite o comando abaixo.',
        );
        shouldKeepListeningRef.current = false;
        setRecordingState('idle');
      } else if (code === 'no-speech') {
        setCaptureHint(
          'Aguardando sua voz... Se o reconhecimento ao vivo não responder, alterne para "Gravar áudio".',
        );
      } else if (code === 'aborted') {
        // Expected on manual stop/pause
      } else {
        shouldKeepListeningRef.current = false;
        if (recognitionRef.current) {
          try {
            recognitionRef.current.onend = null;
            recognitionRef.current.stop();
          } catch {
            // ignore
          }
          recognitionRef.current = null;
        }
        setCaptureMode('audio');
        setCaptureHint(
          'Alternado automaticamente para Gravação de Áudio (IA) para maior compatibilidade com seu navegador.',
        );
        void startAudioRecording();
      }
    };

    rec.onend = () => {
      flushInterimIntoTranscript();
      if (shouldKeepListeningRef.current) {
        restartTimerRef.current = window.setTimeout(() => {
          if (!shouldKeepListeningRef.current) return;
          try {
            rec.start();
          } catch {
            setRecordingState('paused');
          }
        }, 180);
      }
    };

    recognitionRef.current = rec;
    try {
      rec.start();
    } catch {
      recognitionRef.current = null;
      shouldKeepListeningRef.current = false;
      setCaptureMode('audio');
      void startAudioRecording();
    }
  };

  const handlePauseRecording = () => {
    if (captureMode === 'speech') {
      shouldKeepListeningRef.current = false;
      if (restartTimerRef.current !== null) {
        window.clearTimeout(restartTimerRef.current);
        restartTimerRef.current = null;
      }
      if (recognitionRef.current) {
        try {
          recognitionRef.current.onend = null;
          recognitionRef.current.stop();
        } catch {
          // ignore
        }
        recognitionRef.current = null;
      }
      flushInterimIntoTranscript();
      setRecordingState('paused');
    } else if (mediaRecorderRef.current && mediaRecorderRef.current.state === 'recording') {
      try {
        mediaRecorderRef.current.pause();
        setRecordingState('paused');
      } catch {
        stopAllCapture(false);
        setRecordingState('idle');
      }
    }
  };

  const handleResumeOrStart = () => {
    if (
      captureMode === 'audio' &&
      mediaRecorderRef.current &&
      mediaRecorderRef.current.state === 'paused'
    ) {
      try {
        mediaRecorderRef.current.resume();
        setRecordingState('listening');
        return;
      } catch {
        // restart cleanly
      }
    }
    if (captureMode === 'speech' && getBrowserSpeechRecognitionCtor()) {
      startSpeechRecognition();
    } else {
      void startAudioRecording();
    }
  };

  const handleFinishRecordingOnly = () => {
    stopAllCapture(false);
    setRecordingState('idle');
  };

  const handleRedoRecording = () => {
    stopAllCapture(true);
    setRecordingState('idle');
    transcriptRef.current = '';
    interimRef.current = '';
    setTranscript('');
    setInterimText('');
    setElapsedSec(0);
    setErrorMsg(null);
    setErrorRetryable(false);
    setCaptureHint(null);
  };

  const combinedTranscript = useMemo(() => {
    const base = transcript.trim();
    const interim = interimText.trim();
    if (base && interim) return `${base} ${interim}`;
    return base || interim;
  }, [transcript, interimText]);

  const stopAudioAndAwaitTranscript = (): Promise<string | null> => {
    return new Promise((resolve) => {
      if (!mediaRecorderRef.current || mediaRecorderRef.current.state === 'inactive') {
        resolve(transcriptRef.current.trim() || null);
        return;
      }
      transcribeResolverRef.current = resolve;
      try {
        mediaRecorderRef.current.stop();
      } catch {
        transcribeResolverRef.current = null;
        resolve(transcriptRef.current.trim() || null);
      }
    });
  };

  const handleInterpretAndFill = async () => {
    let commandText = combinedTranscript.trim();

    if (recordingState !== 'idle') {
      setRecordingState('idle');
      if (
        captureMode === 'audio' &&
        mediaRecorderRef.current &&
        mediaRecorderRef.current.state !== 'inactive'
      ) {
        const transcribed = await stopAudioAndAwaitTranscript();
        commandText = (transcribed || transcriptRef.current || '').trim();
      } else {
        stopAllCapture(false);
        commandText = (transcriptRef.current || commandText).trim();
      }
    }

    if (!commandText) {
      setErrorMsg('Fale ou escreva o que deseja preencher antes de continuar.');
      setErrorRetryable(false);
      setMinimized(false);
      return;
    }

    setErrorMsg(null);
    setErrorRetryable(false);
    setInterpreting(true);

    try {
      const response = await fetch('/api/voice-form/interpret', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'apex-ui',
        },
        body: JSON.stringify({
          transcript: commandText,
          context,
          memory,
        }),
      });

      const rawText = await response.text();
      let data: VoiceInterpretApiResponse & { retryable?: boolean; code?: string } = {
        ok: false,
        transcript: commandText,
        summary: '',
        patches: [],
        missingRequired: [],
        clarifications: [],
        unrecognizedNotes: [],
        readyToReview: false,
      };
      try {
        data = JSON.parse(rawText);
      } catch {
        // Non-JSON upstream proxy error page
      }

      if (!response.ok || !data.ok) {
        const fallbackByStatus =
          response.status === 429 || response.status === 503 || response.status === 502
            ? 'O serviço de Inteligência Artificial está temporariamente sobrecarregado. Aguarde alguns segundos e clique em "Tentar novamente".'
            : response.status === 403
              ? 'Sessão não autorizada para interpretação por voz. Recarregue a página e tente novamente.'
              : `Não foi possível interpretar o comando com a IA (HTTP ${response.status}). Tente novamente em instantes.`;
        setErrorMsg(data.error || fallbackByStatus);
        setErrorRetryable(
          Boolean(data.retryable) ||
            response.status === 429 ||
            response.status === 502 ||
            response.status === 503 ||
            response.status === 504,
        );
        setMinimized(false);
        return;
      }

      const applied = validateAndApplyVoicePatches(context, data.patches || []);
      onApplyValues(applied);

      const nowIso = new Date().toISOString();
      setMemory((prev) => [
        ...prev.slice(-10),
        {
          role: 'user',
          text: commandText,
          timestampIso: nowIso,
        },
        {
          role: 'assistant',
          text: data.summary || `${applied.appliedLabels.length} campo(s) atualizado(s).`,
          updatedFields: applied.appliedLabels,
          timestampIso: nowIso,
        },
      ]);

      const mergedClarifications = [
        ...(data.clarifications || []),
        ...(data.unrecognizedNotes || []),
      ];

      setLastOutcome({
        summary: data.summary,
        appliedLabels: applied.appliedLabels,
        missingRequired: applied.missingRequired,
        clarifications: mergedClarifications,
        rejectedNotes: applied.rejectedNotes,
      });

      // Clear transcript box so user can immediately speak a follow-up edit command!
      transcriptRef.current = '';
      interimRef.current = '';
      setTranscript('');
      setInterimText('');
      setElapsedSec(0);

      if (applied.appliedLabels.length > 0) {
        onNotify?.(
          `Criar com voz preencheu: ${applied.appliedLabels.slice(0, 4).join(', ')}${applied.appliedLabels.length > 4 ? ` (+${applied.appliedLabels.length - 4})` : ''}. Revise antes de confirmar.`,
          true,
        );
      }

      if (data.finalizeRequested) {
        setOpen(false);
        onNotify?.(
          'Preenchimento por voz finalizado. Confira os campos e confirme manualmente para salvar.',
          true,
        );
      }
    } catch {
      setErrorMsg('Falha de comunicação com o servidor ao consultar a IA de voz. Tente novamente.');
      setErrorRetryable(true);
      setMinimized(false);
    } finally {
      setInterpreting(false);
    }
  };

  const formattedTimer = `${String(Math.floor(elapsedSec / 60)).padStart(2, '0')}:${String(
    elapsedSec % 60,
  ).padStart(2, '0')}`;

  const floatingPanel =
    open && portalTarget
      ? createPortal(
          <div
            ref={panelRef}
            role="region"
            aria-label={`Criar com voz — ${context.moduleTitle}`}
            data-testid={`voice-form-modal-${context.moduleId}`}
            onClick={(e) => e.stopPropagation()}
            style={{
              left: `${position.x}px`,
              top: `${position.y}px`,
            }}
            className={`fixed z-[120] flex flex-col rounded-2xl border border-[#0B1F40]/20 dark:border-[#D4A437]/40 bg-white/98 dark:bg-[#111F36]/98 text-[#0B1F40] dark:text-[#F1F3F8] shadow-[0_20px_55px_rgba(11,31,64,0.28)] backdrop-blur-md transition-[width] duration-150 ${
              minimized
                ? 'w-[320px] max-w-[calc(100vw-16px)]'
                : 'w-[400px] max-w-[calc(100vw-16px)] max-h-[calc(100vh-24px)]'
            } ${dragging ? 'ring-2 ring-[#D4A437]/70 shadow-[0_24px_65px_rgba(11,31,64,0.38)]' : ''}`}
          >
            {/* Draggable Header Bar */}
            <div
              data-testid="voice-drag-handle"
              onPointerDown={handleDragPointerDown}
              onPointerMove={handleDragPointerMove}
              onPointerUp={handleDragPointerUp}
              onPointerCancel={handleDragPointerUp}
              title="Arraste para posicionar onde preferir e visualizar os campos do formulário"
              className={`flex items-center justify-between gap-2 px-3.5 py-2.5 border-b border-[#E0E4EC] dark:border-[#22314D] rounded-t-2xl bg-[#F8FAFD] dark:bg-[#0D1A2E] select-none touch-none ${
                dragging ? 'cursor-grabbing' : 'cursor-grab'
              }`}
            >
              <div className="flex items-center gap-2 min-w-0">
                <GripHorizontal className="h-4 w-4 text-[#8C6A12] dark:text-[#D4A437] shrink-0" />
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span className="text-xs font-extrabold tracking-tight truncate">
                      Criar com voz — {context.moduleTitle}
                    </span>
                    {recordingState === 'listening' && (
                      <span className="h-2 w-2 rounded-full bg-[#0E7A4F] dark:bg-[#34D399] animate-pulse shrink-0" />
                    )}
                  </div>
                  {!minimized && (
                    <p className="text-[10px] text-[#5A6A85] dark:text-[#9EB0CC] truncate">
                      Arraste esta janela para ver os campos livres atrás dela
                    </p>
                  )}
                </div>
              </div>

              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  data-testid="voice-minimize-btn"
                  onClick={() => setMinimized((m) => !m)}
                  aria-label={minimized ? 'Expandir janela de voz' : 'Minimizar janela de voz'}
                  title={minimized ? 'Expandir janela' : 'Minimizar barra flutuante'}
                  className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-[#4B5A73] hover:bg-[#E8EEF8] dark:text-[#B3BFD3] dark:hover:bg-[#1A2D4D] transition-colors cursor-pointer"
                >
                  {minimized ? (
                    <Maximize2 className="h-3.5 w-3.5" />
                  ) : (
                    <Minimize2 className="h-3.5 w-3.5" />
                  )}
                </button>
                <button
                  type="button"
                  data-testid="voice-close-btn"
                  onClick={handleClosePanel}
                  aria-label="Fechar janela de voz"
                  title="Fechar"
                  className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-[#4B5A73] hover:bg-[#FEE2E2] hover:text-[#B03A2E] dark:text-[#B3BFD3] dark:hover:bg-[#2F1518] transition-colors cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            {/* Minimized Compact Floating Bar */}
            {minimized ? (
              <div className="p-2.5 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <button
                    type="button"
                    data-testid="voice-mic-toggle-btn"
                    disabled={transcribingAudio || interpreting}
                    onClick={() => {
                      if (recordingState === 'listening') {
                        handlePauseRecording();
                      } else {
                        handleResumeOrStart();
                      }
                    }}
                    className={`h-9 w-9 rounded-full flex items-center justify-center shrink-0 transition cursor-pointer disabled:opacity-50 ${
                      recordingState === 'listening'
                        ? 'bg-[#0E7A4F] text-white ring-4 ring-[#0E7A4F]/25 animate-pulse'
                        : 'bg-[#0B1F40] dark:bg-[#D4A437] text-white dark:text-[#1A1305]'
                    }`}
                  >
                    {recordingState === 'listening' ? (
                      <Pause className="h-4 w-4" />
                    ) : (
                      <Mic className="h-4 w-4" />
                    )}
                  </button>
                  <div className="min-w-0">
                    <div
                      data-testid="voice-status-label"
                      className="text-xs font-extrabold truncate"
                    >
                      {interpreting
                        ? 'Interpretando...'
                        : transcribingAudio
                          ? 'Transcrevendo...'
                          : recordingState === 'listening'
                            ? `Ouvindo (${formattedTimer})`
                            : combinedTranscript
                              ? 'Pronto para preencher'
                              : `${emptyFields.length} campo(s) livre(s)`}
                    </div>
                    {combinedTranscript && (
                      <p className="text-[10px] text-[#5A6A85] dark:text-[#9EB0CC] truncate">
                        {combinedTranscript}
                      </p>
                    )}
                  </div>
                </div>

                <button
                  type="button"
                  disabled={
                    interpreting ||
                    transcribingAudio ||
                    (!combinedTranscript.trim() &&
                      !(recordingState !== 'idle' && captureMode === 'audio'))
                  }
                  onClick={() => void handleInterpretAndFill()}
                  className="inline-flex items-center gap-1 rounded-lg bg-[#0B1F40] dark:bg-[#D4A437] text-white dark:text-[#1A1305] px-2.5 py-1.5 text-[11px] font-bold shrink-0 cursor-pointer disabled:opacity-45"
                >
                  {interpreting ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Wand2 className="h-3.5 w-3.5" />
                  )}
                  Preencher
                </button>
              </div>
            ) : (
              /* Expanded Floating Body (scrollable if needed, leaves form behind completely accessible) */
              <div className="p-3.5 space-y-3 overflow-y-auto">
                {/* Context & Capture Mode Bar */}
                <div className="rounded-xl border border-[#DCE5F2] dark:border-[#22314D] bg-[#F8FAFD] dark:bg-[#0D1A2E] px-3 py-2 flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5 text-[11px] font-extrabold text-[#0B1F40] dark:text-[#F1F3F8]">
                      <Sparkles className="h-3.5 w-3.5 text-[#8C6A12] dark:text-[#D4A437] shrink-0" />
                      <span className="truncate">{context.operationLabel}</span>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {speechAvailable && recordingState === 'idle' && (
                      <div className="inline-flex rounded-lg border border-[#DCE5F2] dark:border-[#22314D] bg-white dark:bg-[#111F36] p-0.5 text-[10px] font-bold">
                        <button
                          type="button"
                          onClick={() => {
                            setCaptureMode('speech');
                            setCaptureHint(null);
                          }}
                          className={`rounded-md px-2 py-0.5 transition cursor-pointer ${
                            captureMode === 'speech'
                              ? 'bg-[#0B1F40] dark:bg-[#D4A437] text-white dark:text-[#1A1305]'
                              : 'text-[#4B5A73] dark:text-[#B3BFD3]'
                          }`}
                        >
                          Voz ao vivo
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setCaptureMode('audio');
                            setCaptureHint(null);
                          }}
                          className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 transition cursor-pointer ${
                            captureMode === 'audio'
                              ? 'bg-[#0B1F40] dark:bg-[#D4A437] text-white dark:text-[#1A1305]'
                              : 'text-[#4B5A73] dark:text-[#B3BFD3]'
                          }`}
                        >
                          <AudioLines className="h-3 w-3" />
                          Áudio
                        </button>
                      </div>
                    )}
                    {memory.length > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          setMemory([]);
                          setLastOutcome(null);
                        }}
                        className="inline-flex items-center gap-1 rounded-lg border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] px-2 py-0.5 text-[10px] font-bold text-[#4B5A73] dark:text-[#B3BFD3] hover:text-[#B03A2E] cursor-pointer"
                        title="Limpar memória desta operação"
                      >
                        <Trash2 className="h-3 w-3" />
                        Limpar
                      </button>
                    )}
                  </div>
                </div>

                {/* Collapsible Free/Empty Fields Guide */}
                <div className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#FAFBFD] dark:bg-[#0A1424]/70">
                  <button
                    type="button"
                    data-testid="voice-empty-fields-toggle"
                    onClick={() => setShowEmptyFieldsGuide((v) => !v)}
                    className="w-full px-3 py-1.5 flex items-center justify-between text-[11px] font-bold text-[#4B5A73] dark:text-[#B3BFD3] hover:text-[#0B1F40] dark:hover:text-white cursor-pointer"
                  >
                    <span>
                      Campos livres neste formulário ({emptyFields.length} de {context.fields.length})
                    </span>
                    {showEmptyFieldsGuide ? (
                      <ChevronUp className="h-3.5 w-3.5 shrink-0" />
                    ) : (
                      <ChevronDown className="h-3.5 w-3.5 shrink-0" />
                    )}
                  </button>
                  {showEmptyFieldsGuide && (
                    <div
                      data-testid="voice-empty-fields-list"
                      className="px-3 pb-2.5 pt-1 border-t border-[#E0E4EC]/70 dark:border-[#22314D] flex flex-wrap gap-1 max-h-24 overflow-y-auto"
                    >
                      {emptyFields.length === 0 ? (
                        <span className="text-[11px] text-[#0E7A4F] dark:text-[#34D399] font-semibold">
                          Todos os campos mapeados já estão preenchidos. Você pode ditar alterações.
                        </span>
                      ) : (
                        emptyFields.map((f) => (
                          <span
                            key={f.key}
                            className={`rounded-md px-1.5 py-0.5 text-[10px] font-semibold border ${
                              f.required
                                ? 'border-[#D4A437]/50 bg-[#FFFBEB] dark:bg-[#2B2211] text-[#8C6A12] dark:text-[#FCD34D]'
                                : 'border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] text-[#4B5A73] dark:text-[#B3BFD3]'
                            }`}
                          >
                            {f.label}
                            {f.required ? ' *' : ''}
                          </span>
                        ))
                      )}
                    </div>
                  )}
                </div>

                {/* Microphone Control Bar */}
                <div
                  className={`rounded-xl border p-3 flex items-center justify-between gap-2.5 transition ${
                    recordingState === 'listening'
                      ? 'border-[#0E7A4F] dark:border-[#34D399] bg-[#F2FBF6] dark:bg-[#0C221A]'
                      : 'border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36]'
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <button
                      type="button"
                      data-testid="voice-mic-toggle-btn"
                      disabled={transcribingAudio || interpreting}
                      onClick={() => {
                        if (recordingState === 'listening') {
                          handlePauseRecording();
                        } else {
                          handleResumeOrStart();
                        }
                      }}
                      aria-label={
                        recordingState === 'listening'
                          ? 'Pausar gravação de voz'
                          : 'Iniciar gravação de voz'
                      }
                      className={`h-11 w-11 rounded-full flex items-center justify-center shrink-0 transition cursor-pointer disabled:opacity-50 ${
                        recordingState === 'listening'
                          ? 'bg-[#0E7A4F] text-white ring-4 ring-[#0E7A4F]/25 animate-pulse'
                          : 'bg-[#0B1F40] dark:bg-[#D4A437] text-white dark:text-[#1A1305] hover:brightness-110'
                      }`}
                    >
                      {recordingState === 'listening' ? (
                        <Pause className="h-4.5 w-4.5" />
                      ) : (
                        <Mic className="h-4.5 w-4.5" />
                      )}
                    </button>

                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span
                          data-testid="voice-status-label"
                          className={`text-xs font-extrabold ${
                            recordingState === 'listening'
                              ? 'text-[#0E7A4F] dark:text-[#34D399]'
                              : 'text-[#0B1F40] dark:text-[#F1F3F8]'
                          }`}
                        >
                          {transcribingAudio
                            ? 'Transcrevendo áudio...'
                            : recordingState === 'listening'
                              ? captureMode === 'audio'
                                ? 'Gravando áudio...'
                                : 'Ouvindo agora...'
                              : recordingState === 'paused'
                                ? 'Gravação pausada'
                                : 'Pronto para ouvir'}
                        </span>
                        {(recordingState === 'listening' || elapsedSec > 0) && (
                          <span className="font-mono-num text-[11px] font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
                            {formattedTimer}
                          </span>
                        )}
                      </div>
                      <p className="text-[10px] text-[#4B5A73] dark:text-[#9EB0CC] leading-snug">
                        {captureHint
                          ? captureHint
                          : recordingState === 'listening'
                            ? 'Olhe os campos do formulário e fale naturalmente.'
                            : 'Clique no microfone para ditar ou digite abaixo.'}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    {recordingState === 'paused' && (
                      <button
                        type="button"
                        onClick={handleResumeOrStart}
                        title="Continuar gravação"
                        className="inline-flex items-center gap-1 rounded-lg bg-[#0E7A4F] text-white px-2 py-1 text-[11px] font-bold cursor-pointer"
                      >
                        <Play className="h-3 w-3" />
                      </button>
                    )}
                    {recordingState !== 'idle' && (
                      <button
                        type="button"
                        onClick={handleFinishRecordingOnly}
                        title="Parar gravação"
                        className="inline-flex items-center gap-1 rounded-lg border border-[#CBD5E1] dark:border-[#2A3E61] bg-white dark:bg-[#0D1A2E] px-2 py-1 text-[11px] font-bold text-[#0B1F40] dark:text-[#F1F3F8] cursor-pointer"
                      >
                        <MicOff className="h-3 w-3" />
                      </button>
                    )}
                    {(transcript || elapsedSec > 0) && (
                      <button
                        type="button"
                        onClick={handleRedoRecording}
                        title="Refazer transcrição"
                        className="inline-flex items-center gap-1 rounded-lg border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#0D1A2E] px-2 py-1 text-[11px] font-bold text-[#4B5A73] dark:text-[#B3BFD3] hover:text-[#B03A2E] cursor-pointer"
                      >
                        <RotateCcw className="h-3 w-3" />
                      </button>
                    )}
                  </div>
                </div>

                {/* Editable Transcript */}
                <label className="block text-[11px] font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
                  Transcrição editável
                  <textarea
                    rows={3}
                    data-testid="voice-transcript-input"
                    value={combinedTranscript}
                    onChange={(e) => {
                      interimRef.current = '';
                      transcriptRef.current = e.target.value;
                      setInterimText('');
                      setTranscript(e.target.value);
                    }}
                    placeholder={
                      exampleHint ||
                      'Fale naturalmente o que deseja preencher ou alterar nos campos visíveis...'
                    }
                    className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-xs font-normal text-[#0B1F40] dark:text-[#F1F3F8] focus:border-[#0B1F40] dark:focus:border-[#D4A437] outline-none"
                  />
                </label>

                {/* Error Banner */}
                {errorMsg && (
                  <div
                    role="alert"
                    data-testid="voice-error-banner"
                    className="rounded-xl border border-[#B03A2E]/35 bg-[#FEF2F2] dark:bg-[#2F1518] px-3 py-2 text-[11px] text-[#991B1B] dark:text-[#FCA5A5] flex items-start justify-between gap-2"
                  >
                    <div className="flex items-start gap-1.5 min-w-0">
                      <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                      <span>{errorMsg}</span>
                    </div>
                    {errorRetryable && combinedTranscript.trim().length > 0 && (
                      <button
                        type="button"
                        disabled={interpreting || transcribingAudio}
                        onClick={() => void handleInterpretAndFill()}
                        className="inline-flex items-center gap-1 rounded-lg border border-[#B03A2E]/40 bg-white dark:bg-[#1E0F11] px-2 py-1 text-[10px] font-bold text-[#991B1B] dark:text-[#FCA5A5] hover:brightness-95 shrink-0 cursor-pointer disabled:opacity-50"
                      >
                        <RefreshCw className="h-3 w-3" />
                        Tentar
                      </button>
                    )}
                  </div>
                )}

                {/* Last Applied Outcome + Validation Feedback */}
                {lastOutcome && (
                  <div
                    data-testid="voice-outcome-card"
                    className="rounded-xl border border-[#0E7A4F]/30 dark:border-[#34D399]/30 bg-[#F4FBF7] dark:bg-[#0D211B] p-2.5 space-y-1.5 text-[11px]"
                  >
                    <div className="flex items-start gap-1.5 font-bold text-[#0E7A4F] dark:text-[#34D399]">
                      <CheckCircle2 className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                      <span>{lastOutcome.summary}</span>
                    </div>

                    {lastOutcome.appliedLabels.length > 0 && (
                      <div className="text-[10px] text-[#0B1F40] dark:text-[#DCE6F5]">
                        <span className="font-bold">Atualizados:</span>{' '}
                        {lastOutcome.appliedLabels.join(' · ')}
                      </div>
                    )}

                    {lastOutcome.missingRequired.length > 0 && (
                      <div className="rounded-lg border border-[#F59E0B]/40 bg-[#FFFBEB] dark:bg-[#2B2211] px-2 py-1.5 text-[10px] text-[#92400E] dark:text-[#FCD34D]">
                        <span className="font-bold">Obrigatórios pendentes:</span>{' '}
                        {lastOutcome.missingRequired.map((m) => m.label).join(', ')}.
                      </div>
                    )}

                    {(lastOutcome.clarifications.length > 0 ||
                      lastOutcome.rejectedNotes.length > 0) && (
                      <div className="rounded-lg border border-[#CBD5E1] dark:border-[#2A3E61] bg-white/80 dark:bg-[#111F36] px-2 py-1.5 text-[10px] text-[#4B5A73] dark:text-[#B3BFD3] space-y-0.5">
                        {lastOutcome.clarifications.map((c, idx) => (
                          <div key={`clar-${idx}`}>• {c}</div>
                        ))}
                        {lastOutcome.rejectedNotes.map((r, idx) => (
                          <div key={`rej-${idx}`}>• {r}</div>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {/* Operation Context Memory Timeline */}
                {memory.length > 0 && (
                  <div className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#FAFBFD] dark:bg-[#0A1424]/70 p-2.5 space-y-1">
                    <div className="text-[9px] font-extrabold uppercase tracking-wider text-[#5A6A85] dark:text-[#9AA8C0]">
                      Memória ({Math.ceil(memory.length / 2)} comando(s))
                    </div>
                    <div className="max-h-20 overflow-y-auto space-y-0.5 text-[10px]">
                      {memory.map((turn, idx) => (
                        <div
                          key={`${turn.timestampIso}-${idx}`}
                          className={
                            turn.role === 'user'
                              ? 'text-[#0B1F40] dark:text-[#E2E8F0] font-semibold'
                              : 'text-[#0E7A4F] dark:text-[#34D399] pl-2'
                          }
                        >
                          {turn.role === 'user' ? `Você: "${turn.text}"` : `IA: ${turn.text}`}
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Footer Actions */}
                <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#E0E4EC] dark:border-[#22314D]">
                  <button
                    type="button"
                    onClick={handleClosePanel}
                    className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] px-3 py-1.5 text-[11px] font-bold text-[#4B5A73] dark:text-[#B3BFD3] hover:text-[#0B1F40] dark:hover:text-white cursor-pointer"
                  >
                    {lastOutcome ? 'Concluir e revisar' : 'Fechar'}
                  </button>

                  <button
                    type="button"
                    disabled={
                      interpreting ||
                      transcribingAudio ||
                      (!combinedTranscript.trim() &&
                        !(recordingState !== 'idle' && captureMode === 'audio'))
                    }
                    data-testid="voice-interpret-submit-btn"
                    onClick={() => void handleInterpretAndFill()}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-[#0B1F40] dark:bg-[#D4A437] text-white dark:text-[#1A1305] px-4 py-1.5 text-[11px] font-bold hover:brightness-110 transition cursor-pointer disabled:opacity-50"
                  >
                    {interpreting || transcribingAudio ? (
                      <>
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        <span>
                          {transcribingAudio ? 'Transcrevendo...' : 'Interpretando...'}
                        </span>
                      </>
                    ) : (
                      <>
                        <Wand2 className="h-3.5 w-3.5" />
                        <span>
                          {lastOutcome ? 'Aplicar alteração' : 'Interpretar e preencher'}
                        </span>
                      </>
                    )}
                  </button>
                </div>
              </div>
            )}
          </div>,
          portalTarget,
        )
      : null;

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        disabled={disabled}
        data-testid={`voice-form-trigger-${context.moduleId}`}
        onClick={handleOpenPanel}
        title={`Preencher ${context.operationLabel} falando naturalmente`}
        className={`inline-flex items-center gap-1.5 rounded-xl border border-[#0B1F40]/20 dark:border-[#D4A437]/40 bg-[#F4F7FC] dark:bg-[#14233C] hover:bg-[#0B1F40] hover:text-white dark:hover:bg-[#D4A437] dark:hover:text-[#1A1305] text-[#0B1F40] dark:text-[#F1F3F8] font-bold transition cursor-pointer whitespace-nowrap disabled:opacity-45 ${
          compact ? 'px-2.5 py-1.5 text-[11px]' : 'px-3.5 py-2 text-xs'
        }`}
      >
        <Mic className={compact ? 'h-3.5 w-3.5 shrink-0' : 'h-4 w-4 shrink-0'} />
        <span>{label}</span>
      </button>

      {floatingPanel}
    </>
  );
}
