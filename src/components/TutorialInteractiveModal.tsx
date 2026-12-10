import { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  CheckCircle2,
  ExternalLink,
  Lightbulb,
  Monitor,
  Pause,
  Play,
  Square,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { TutorialItem, TutorialModuleDefinition } from '../types/apex';
import { Modal } from './Modal';

interface TutorialInteractiveModalProps {
  open: boolean;
  tutorial: TutorialItem | null;
  moduleDef?: TutorialModuleDefinition | null;
  contextLabel?: string;
  actionLabel?: string;
  onAction?: () => void;
  onClose: () => void;
}

const SPEED_OPTIONS = [0.9, 1, 1.25] as const;

export function TutorialInteractiveModal({
  open,
  tutorial,
  moduleDef,
  contextLabel,
  actionLabel,
  onAction,
  onClose,
}: TutorialInteractiveModalProps) {
  const [stepIndex, setStepIndex] = useState(0);
  const [rate, setRate] = useState<number>(1);
  const [audioState, setAudioState] = useState<'idle' | 'playing' | 'paused'>('idle');
  const [autoAdvance, setAutoAdvance] = useState(true);
  const [ttsSupported, setTtsSupported] = useState(true);
  const isSequenceActiveRef = useRef(false);

  const steps = tutorial?.passos || [];
  const activeStep = steps[stepIndex] || steps[0] || null;

  const stopSpeech = () => {
    isSequenceActiveRef.current = false;
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // ignore browser speech cancellation errors
      }
    }
    setAudioState('idle');
  };

  useEffect(() => {
    setTtsSupported(typeof window !== 'undefined' && 'speechSynthesis' in window);
  }, []);

  useEffect(() => {
    setStepIndex(0);
    stopSpeech();
  }, [tutorial?.id, open]);

  useEffect(() => {
    return () => {
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        try {
          window.speechSynthesis.cancel();
        } catch {
          // ignore
        }
      }
    };
  }, []);

  const speakStep = (index: number, continueSequence: boolean) => {
    if (!tutorial || !ttsSupported || typeof window === 'undefined' || !('speechSynthesis' in window)) {
      return;
    }
    const targetStep = tutorial.passos[index];
    if (!targetStep) {
      stopSpeech();
      return;
    }

    try {
      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(
        `Passo ${index + 1} de ${tutorial.passos.length}: ${targetStep.titulo}. ${targetStep.roteiroAudio}`,
      );
      utterance.lang = 'pt-BR';
      utterance.rate = rate;

      const voices = window.speechSynthesis.getVoices();
      const ptVoice =
        voices.find((v) => v.lang.toLowerCase().startsWith('pt-br')) ||
        voices.find((v) => v.lang.toLowerCase().startsWith('pt'));
      if (ptVoice) {
        utterance.voice = ptVoice;
      }

      isSequenceActiveRef.current = continueSequence;
      setStepIndex(index);
      setAudioState('playing');

      utterance.onend = () => {
        if (isSequenceActiveRef.current && index + 1 < tutorial.passos.length) {
          speakStep(index + 1, true);
        } else {
          isSequenceActiveRef.current = false;
          setAudioState('idle');
        }
      };

      utterance.onerror = () => {
        isSequenceActiveRef.current = false;
        setAudioState('idle');
      };

      window.speechSynthesis.speak(utterance);
    } catch {
      setAudioState('idle');
    }
  };

  const handleTogglePlayPause = () => {
    if (!ttsSupported || typeof window === 'undefined' || !('speechSynthesis' in window)) {
      return;
    }
    if (audioState === 'playing') {
      try {
        window.speechSynthesis.pause();
        setAudioState('paused');
      } catch {
        stopSpeech();
      }
      return;
    }
    if (audioState === 'paused') {
      try {
        window.speechSynthesis.resume();
        setAudioState('playing');
      } catch {
        speakStep(stepIndex, autoAdvance);
      }
      return;
    }
    speakStep(stepIndex, autoAdvance);
  };

  const handleSelectStep = (nextIndex: number) => {
    const bounded = Math.max(0, Math.min(steps.length - 1, nextIndex));
    setStepIndex(bounded);
    if (audioState === 'playing') {
      speakStep(bounded, autoAdvance);
    } else {
      stopSpeech();
    }
  };

  const handleCloseModal = () => {
    stopSpeech();
    onClose();
  };

  if (!tutorial) return null;

  const progressPercent = steps.length > 0 ? Math.round(((stepIndex + 1) / steps.length) * 100) : 0;

  return (
    <Modal
      open={open}
      title={tutorial.titulo}
      maxWidthClass="max-w-4xl"
      onClose={handleCloseModal}
    >
      <div data-testid="tutorial-interactive-modal" className="space-y-5">
        {/* Metadata header line — zero pills, clean dot-separated typography */}
        <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[#E3EAF4] dark:border-[#1B3050]">
          <div className="space-y-1">
            <div className="text-xs font-semibold text-[#4A5E7A] dark:text-[#9DB2CE]">
              {moduleDef?.titulo || 'Tutorial do Sistema'}
              {contextLabel ? (
                <>
                  <span aria-hidden="true" className="mx-1.5">·</span>
                  <span>{contextLabel}</span>
                </>
              ) : null}
              <span aria-hidden="true" className="mx-1.5">·</span>
              <span className="font-mono-num">{tutorial.duracaoEstimada}</span>
              <span aria-hidden="true" className="mx-1.5">·</span>
              <span className="font-mono-num">{steps.length} passo(s)</span>
            </div>
            <p className="text-sm text-[#1F2D45] dark:text-[#DCE6F5]">{tutorial.resumo}</p>
          </div>

          {actionLabel && onAction && (
            <button
              type="button"
              onClick={() => {
                stopSpeech();
                onAction();
              }}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#0B1F40] dark:bg-[#D4A437] text-white dark:text-[#0B1424] px-3.5 py-2 text-xs font-extrabold hover:brightness-110 transition cursor-pointer whitespace-nowrap"
            >
              <ExternalLink className="h-3.5 w-3.5" />
              <span>{actionLabel}</span>
            </button>
          )}
        </div>

        {/* Audio Narration Bar */}
        <section
          aria-label="Narração em áudio do tutorial"
          className="rounded-2xl border border-[#DCE5F2] dark:border-[#1B3050] bg-[#F6F9FD] dark:bg-[#091529] p-3.5"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#0B1F40] dark:bg-[#D4A437] text-white dark:text-[#0B1424]">
                {ttsSupported ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
              </div>
              <div className="min-w-0">
                <div className="text-xs font-extrabold text-[#0A1D3B] dark:text-[#F1F5FB]">
                  Áudio guiado em português
                </div>
                <div className="text-[11px] text-[#4A5E7A] dark:text-[#9DB2CE]">
                  {ttsSupported
                    ? audioState === 'playing'
                      ? `Reproduzindo passo ${stepIndex + 1} de ${steps.length}`
                      : audioState === 'paused'
                        ? `Narração pausada no passo ${stepIndex + 1}`
                        : 'Ouça a explicação enquanto acompanha a demonstração visual'
                    : 'Narração de voz indisponível neste navegador — acompanhe pelo guia visual e escrito abaixo'}
                </div>
              </div>
            </div>

            {ttsSupported && (
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  data-testid="tutorial-audio-play-btn"
                  onClick={handleTogglePlayPause}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#0B1F40] dark:bg-[#D4A437] text-white dark:text-[#0B1424] px-3 py-1.5 text-xs font-extrabold hover:brightness-110 transition cursor-pointer whitespace-nowrap"
                >
                  {audioState === 'playing' ? (
                    <>
                      <Pause className="h-3.5 w-3.5" />
                      <span>Pausar áudio</span>
                    </>
                  ) : (
                    <>
                      <Play className="h-3.5 w-3.5" />
                      <span>{audioState === 'paused' ? 'Continuar' : 'Ouvir tutorial'}</span>
                    </>
                  )}
                </button>

                {audioState !== 'idle' && (
                  <button
                    type="button"
                    onClick={stopSpeech}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-[#DCE5F2] dark:border-[#22314D] bg-white dark:bg-[#111F36] px-2.5 py-1.5 text-xs font-bold text-[#334155] dark:text-[#DCE6F5] hover:bg-[#EEF3FA] dark:hover:bg-[#162742] cursor-pointer whitespace-nowrap"
                  >
                    <Square className="h-3 w-3" />
                    <span>Parar</span>
                  </button>
                )}

                <div className="inline-flex rounded-xl border border-[#DCE5F2] dark:border-[#22314D] bg-white dark:bg-[#111F36] p-0.5 text-[11px]">
                  {SPEED_OPTIONS.map((opt) => (
                    <button
                      key={opt}
                      type="button"
                      onClick={() => {
                        setRate(opt);
                        if (audioState === 'playing') {
                          speakStep(stepIndex, autoAdvance);
                        }
                      }}
                      className={`px-2 py-1 rounded-lg font-mono-num font-bold cursor-pointer whitespace-nowrap ${
                        rate === opt
                          ? 'bg-[#0B1F40] dark:bg-[#D4A437] text-white dark:text-[#0B1424]'
                          : 'text-[#4A5E7A] dark:text-[#9DB2CE]'
                      }`}
                    >
                      {opt}x
                    </button>
                  ))}
                </div>

                <label className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#4A5E7A] dark:text-[#9DB2CE] cursor-pointer whitespace-nowrap">
                  <input
                    type="checkbox"
                    checked={autoAdvance}
                    onChange={(e) => setAutoAdvance(e.target.checked)}
                    className="h-3.5 w-3.5 accent-[#0B1F40]"
                  />
                  <span>Avançar passos</span>
                </label>
              </div>
            )}
          </div>
        </section>

        {/* Visual Demonstration + Step-by-Step Grid */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          {/* Left: Interactive Visual Walkthrough Stage */}
          <div className="lg:col-span-7 flex flex-col justify-between rounded-2xl border border-[#DCE5F2] dark:border-[#1B3050] bg-white dark:bg-[#0D1B33] overflow-hidden">
            {/* Simulated Application Chrome */}
            <div className="flex items-center justify-between gap-2 px-4 py-2.5 bg-[#0B1F40] text-white text-xs">
              <div className="flex items-center gap-2 min-w-0">
                <Monitor className="h-3.5 w-3.5 text-[#E5BC5E] shrink-0" />
                <span className="font-bold truncate">
                  Demonstração visual · {activeStep?.elementoTela}
                </span>
              </div>
              <span className="font-mono-num text-[11px] text-[#B9CAE5] whitespace-nowrap">
                Passo {stepIndex + 1}/{steps.length}
              </span>
            </div>

            {/* Visual Stage Content */}
            {activeStep && (
              <div className="p-5 space-y-4 flex-1">
                <div className="h-1.5 w-full rounded-full bg-[#E6EDF7] dark:bg-[#172844] overflow-hidden">
                  <div
                    className="h-full rounded-full bg-[#0E7A54] dark:bg-[#D4A437] transition-all duration-300"
                    style={{ width: `${progressPercent}%` }}
                  />
                </div>

                {/* Highlighted Screen Area Wireframe */}
                <div className="rounded-xl border-2 border-dashed border-[#0B1F40]/30 dark:border-[#D4A437]/45 bg-[#F4F8FD] dark:bg-[#081325] p-4 space-y-3">
                  <div className="text-[11px] font-bold uppercase tracking-wider text-[#0B1F40] dark:text-[#E5BC5E]">
                    Onde clicar na tela
                  </div>
                  <div className="text-sm font-extrabold text-[#0A1D3B] dark:text-[#F1F5FB]">
                    {activeStep.elementoTela}
                  </div>
                  <div className="rounded-lg border border-[#DCE5F2] dark:border-[#1F3559] bg-white dark:bg-[#0E1E38] p-3 text-xs text-[#334155] dark:text-[#DCE6F5]">
                    <span className="font-bold text-[#0E7A54] dark:text-[#34D399]">
                      Destaque visual:{' '}
                    </span>
                    {activeStep.destaqueVisual}
                  </div>
                </div>

                {/* Step Explanation */}
                <div className="space-y-2">
                  <h4 className="font-display text-base font-extrabold text-[#0A1D3B] dark:text-[#F1F5FB]">
                    {stepIndex + 1}. {activeStep.titulo}
                  </h4>
                  <p className="text-sm leading-relaxed text-[#334155] dark:text-[#CBD5E1]">
                    {activeStep.descricao}
                  </p>
                </div>

                {/* Expected Outcome */}
                <div className="rounded-xl border border-[#C6E8D9] dark:border-[#1E4F3D] bg-[#F1FBF6] dark:bg-[#0A251D] p-3 text-xs text-[#0B4F37] dark:text-[#8EE3C1] flex items-start gap-2">
                  <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" />
                  <div>
                    <span className="font-extrabold">Resultado esperado: </span>
                    {activeStep.acaoEsperada}
                  </div>
                </div>
              </div>
            )}

            {/* Prev / Next Navigation Footer */}
            <div className="flex items-center justify-between gap-2 px-4 py-3 border-t border-[#E3EAF4] dark:border-[#1B3050] bg-[#F8FAFD] dark:bg-[#091529]">
              <button
                type="button"
                disabled={stepIndex === 0}
                onClick={() => handleSelectStep(stepIndex - 1)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[#DCE5F2] dark:border-[#22314D] bg-white dark:bg-[#111F36] px-3 py-1.5 text-xs font-bold text-[#1E293B] dark:text-[#E2E8F0] disabled:opacity-40 cursor-pointer whitespace-nowrap"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                <span>Anterior</span>
              </button>

              <span className="text-xs font-mono-num font-bold text-[#4A5E7A] dark:text-[#9DB2CE]">
                {progressPercent}% concluído
              </span>

              <button
                type="button"
                disabled={stepIndex >= steps.length - 1}
                onClick={() => handleSelectStep(stepIndex + 1)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#0B1F40] dark:bg-[#D4A437] text-white dark:text-[#0B1424] px-3 py-1.5 text-xs font-extrabold disabled:opacity-40 cursor-pointer whitespace-nowrap"
              >
                <span>Próximo passo</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          {/* Right: Clickable Step-by-Step Guide & Quick Tip */}
          <div className="lg:col-span-5 space-y-3">
            <div className="rounded-2xl border border-[#DCE5F2] dark:border-[#1B3050] bg-white dark:bg-[#0D1B33] p-4 space-y-2.5">
              <div className="flex items-center gap-2 text-xs font-extrabold uppercase tracking-wider text-[#4A5E7A] dark:text-[#9DB2CE]">
                <BookOpen className="h-3.5 w-3.5" />
                <span>Passo a passo do tutorial</span>
              </div>

              <ol className="space-y-2">
                {steps.map((step, idx) => {
                  const isCurrent = idx === stepIndex;
                  const isCompleted = idx < stepIndex;
                  return (
                    <li key={step.id}>
                      <button
                        type="button"
                        onClick={() => handleSelectStep(idx)}
                        className={`w-full text-left rounded-xl border p-2.5 transition cursor-pointer flex items-start gap-2.5 ${
                          isCurrent
                            ? 'border-[#0B1F40] dark:border-[#D4A437] bg-[#F2F6FC] dark:bg-[#132542]'
                            : 'border-[#E6EDF7] dark:border-[#1B3050] hover:bg-[#F8FAFD] dark:hover:bg-[#10203A]'
                        }`}
                      >
                        <span
                          className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-lg text-xs font-mono-num font-extrabold ${
                            isCurrent
                              ? 'bg-[#0B1F40] dark:bg-[#D4A437] text-white dark:text-[#0B1424]'
                              : isCompleted
                                ? 'bg-[#0E7A54]/15 text-[#0E7A54] dark:text-[#34D399]'
                                : 'bg-[#EEF3FA] dark:bg-[#182B4B] text-[#4A5E7A] dark:text-[#9DB2CE]'
                          }`}
                        >
                          {idx + 1}
                        </span>
                        <div className="min-w-0">
                          <div className="text-xs font-extrabold text-[#0A1D3B] dark:text-[#F1F5FB]">
                            {step.titulo}
                          </div>
                          <div className="text-[11px] text-[#4A5E7A] dark:text-[#9DB2CE] line-clamp-2 mt-0.5">
                            {step.descricao}
                          </div>
                        </div>
                      </button>
                    </li>
                  );
                })}
              </ol>
            </div>

            {tutorial.preRequisitos && tutorial.preRequisitos.length > 0 && (
              <div className="rounded-xl border border-[#DCE5F2] dark:border-[#1B3050] bg-[#F8FAFD] dark:bg-[#091529] p-3 text-xs space-y-1">
                <div className="font-extrabold text-[#0A1D3B] dark:text-[#F1F5FB]">
                  Pré-requisitos
                </div>
                <ul className="list-disc pl-4 space-y-0.5 text-[#4A5E7A] dark:text-[#9DB2CE]">
                  {tutorial.preRequisitos.map((req) => (
                    <li key={req}>{req}</li>
                  ))}
                </ul>
              </div>
            )}

            <div className="rounded-xl border border-[#EBD6A2] dark:border-[#5D4615] bg-[#FEF9EC] dark:bg-[#231B0B] p-3.5 text-xs text-[#6B4B08] dark:text-[#F5D67B] flex items-start gap-2.5">
              <Lightbulb className="h-4 w-4 shrink-0 mt-0.5" />
              <div>
                <span className="font-extrabold">Dica prática: </span>
                {tutorial.dicaRapida}
              </div>
            </div>
          </div>
        </div>
      </div>
    </Modal>
  );
}
