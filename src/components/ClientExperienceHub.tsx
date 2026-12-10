import { FormEvent, useMemo, useState } from 'react';
import {
  Award,
  Calculator,
  CheckCircle2,
  HelpCircle,
  MessageSquareHeart,
  RotateCcw,
  Star,
} from 'lucide-react';
import {
  AppState,
  Client,
  ClientSatisfactionFeedback,
  SatisfactionCategory,
} from '../types/apex';
import {
  buildClientHealthMetrics,
  buildClientSatisfactionSummary,
  calculateMarginAndBreakEven,
  ENTREPRENEUR_QUIZ_QUESTIONS,
  getGreetingByHour,
} from '../utils/clientEngagement';
import { brl, todayIso, uid } from '../utils/format';

interface ClientExperienceHubProps {
  client: Client;
  state: AppState;
  readOnly?: boolean;
  onUpdateState?: (updater: (prev: AppState) => AppState, auditAction?: string) => void;
  onNotify: (msg: string, isOk?: boolean) => void;
}

const CATEGORY_LABELS: Record<SatisfactionCategory, string> = {
  atendimento: 'Atendimento',
  agilidade: 'Agilidade nas entregas',
  sistema: 'Facilidade do portal',
  geral: 'Experiência geral',
};

export function ClientExperienceHub({
  client,
  state,
  readOnly = false,
  onUpdateState,
  onNotify,
}: ClientExperienceHubProps) {
  const today = todayIso();
  const greeting = getGreetingByHour();

  const health = useMemo(
    () => buildClientHealthMetrics(client, state, today),
    [client, state, today],
  );

  const satisfaction = useMemo(
    () => buildClientSatisfactionSummary(state.clientFeedbacks || [], client.id),
    [state.clientFeedbacks, client.id],
  );

  const clientFeedbackHistory = useMemo(
    () =>
      (state.clientFeedbacks || [])
        .filter((f) => f.cli === client.id)
        .sort((a, b) => b.criadoEm - a.criadoEm)
        .slice(0, 5),
    [state.clientFeedbacks, client.id],
  );

  // Satisfaction form state
  const [rating, setRating] = useState<number>(5);
  const [category, setCategory] = useState<SatisfactionCategory>('atendimento');
  const [comment, setComment] = useState('');
  const [justSubmitted, setJustSubmitted] = useState(false);

  // Margin & Break-Even simulator state
  const [unitCost, setUnitCost] = useState('120');
  const [desiredMargin, setDesiredMargin] = useState('35');
  const [fixedCosts, setFixedCosts] = useState('4500');

  const simResult = useMemo(
    () =>
      calculateMarginAndBreakEven(
        Number(unitCost) || 0,
        Number(desiredMargin) || 1,
        Number(fixedCosts) || 0,
      ),
    [unitCost, desiredMargin, fixedCosts],
  );

  // Interactive Entrepreneur Quiz state
  const [quizIndex, setQuizIndex] = useState(0);
  const [selectedAnswer, setSelectedAnswer] = useState<number | null>(null);
  const [quizScore, setQuizScore] = useState(0);
  const [quizFinished, setQuizFinished] = useState(false);

  const currentQuestion = ENTREPRENEUR_QUIZ_QUESTIONS[quizIndex];

  const handleSelectQuizOption = (optionIndex: number) => {
    if (selectedAnswer !== null) return;
    setSelectedAnswer(optionIndex);
    if (optionIndex === currentQuestion.correctIndex) {
      setQuizScore((s) => s + 1);
    }
  };

  const handleNextQuestion = () => {
    if (quizIndex + 1 < ENTREPRENEUR_QUIZ_QUESTIONS.length) {
      setQuizIndex((i) => i + 1);
      setSelectedAnswer(null);
    } else {
      setQuizFinished(true);
    }
  };

  const handleRestartQuiz = () => {
    setQuizIndex(0);
    setSelectedAnswer(null);
    setQuizScore(0);
    setQuizFinished(false);
  };

  const handleSubmitFeedback = (e: FormEvent) => {
    e.preventDefault();
    if (!onUpdateState) return;
    const item: ClientSatisfactionFeedback = {
      id: uid(),
      cli: client.id,
      nota: rating,
      categoria: category,
      comentario: comment.trim() || undefined,
      respondidoPor: client.nome,
      criadoEm: Date.now(),
    };
    onUpdateState(
      (prev) => ({
        ...prev,
        clientFeedbacks: [item, ...(prev.clientFeedbacks || [])],
      }),
      `Avaliação de satisfação (${rating}/5 estrelas) registrada para ${client.nome}`,
    );
    setComment('');
    setJustSubmitted(true);
    onNotify('Obrigado! Sua avaliação de satisfação foi registrada.', true);
  };

  return (
    <div className="space-y-5">
      {/* 1. Welcome & Company Regularity Journey */}
      <section className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-xs font-semibold text-[#8C6A12] dark:text-[#D4A437]">
              {greeting}, {client.nome}
            </p>
            <h3 className="text-lg font-extrabold text-[#0B1F40] dark:text-[#F1F3F8]">
              Jornada de Regularidade e Conquistas da Empresa
            </h3>
            <p className="text-xs text-[#4B5A73] dark:text-[#B3BFD3]">
              Acompanhe em tempo real o nível de organização documental e tributária da sua empresa.
            </p>
          </div>
          <div className="text-right">
            <div className="text-2xl font-extrabold font-mono-num text-[#0B1F40] dark:text-[#F1F3F8]">
              {health.score}%
            </div>
            <div className="text-xs font-semibold text-[#0E7A4F] dark:text-[#4CC38A]">
              {health.label}
            </div>
          </div>
        </div>

        {/* Progress Bar */}
        <div className="w-full h-2.5 rounded-full bg-[#EEF2F7] dark:bg-[#0A1424] overflow-hidden">
          <div
            className="h-full rounded-full bg-[#0E7A4F] dark:bg-[#4CC38A] transition-all duration-300"
            style={{ width: `${health.score}%` }}
          />
        </div>

        {/* Milestones grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-1">
          {health.milestones.map((m) => (
            <div
              key={m.id}
              className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F8FAFD] dark:bg-[#0D192D] p-3.5 space-y-1.5"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-extrabold text-[#0B1F40] dark:text-[#F1F3F8]">
                  {m.title}
                </span>
                {m.achieved ? (
                  <CheckCircle2 className="h-4 w-4 text-[#0E7A4F] dark:text-[#4CC38A] shrink-0" />
                ) : (
                  <Award className="h-4 w-4 text-[#7D8B9F] shrink-0" />
                )}
              </div>
              <p className="text-[11px] text-[#4B5A73] dark:text-[#B3BFD3] leading-relaxed">
                {m.description}
              </p>
            </div>
          ))}
        </div>
      </section>

      {/* 2. Interactive Tools Row: Margin Simulator + Entrepreneur Quiz */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Margin & Break-Even Simulator */}
        <section className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] p-5 space-y-4">
          <div className="flex items-start gap-2.5">
            <Calculator className="h-5 w-5 text-[#8C6A12] dark:text-[#D4A437] mt-0.5 shrink-0" />
            <div>
              <h4 className="text-sm font-extrabold text-[#0B1F40] dark:text-[#F1F3F8]">
                Simulador Rápido de Preço e Ponto de Equilíbrio
              </h4>
              <p className="text-xs text-[#4B5A73] dark:text-[#B3BFD3]">
                Teste custos e margens desejadas para precificar produtos ou serviços com segurança.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
              Custo unitário (R$)
              <input
                type="number"
                min="0"
                step="0.01"
                value={unitCost}
                onChange={(e) => setUnitCost(e.target.value)}
                className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-1.5 text-sm font-mono-num text-[#0B1F40] dark:text-[#F1F3F8]"
              />
            </label>
            <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
              Margem desejada (%)
              <input
                type="number"
                min="1"
                max="90"
                value={desiredMargin}
                onChange={(e) => setDesiredMargin(e.target.value)}
                className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-1.5 text-sm font-mono-num text-[#0B1F40] dark:text-[#F1F3F8]"
              />
            </label>
            <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
              Custos fixos/mês (R$)
              <input
                type="number"
                min="0"
                step="10"
                value={fixedCosts}
                onChange={(e) => setFixedCosts(e.target.value)}
                className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-1.5 text-sm font-mono-num text-[#0B1F40] dark:text-[#F1F3F8]"
              />
            </label>
          </div>

          <div className="grid grid-cols-2 gap-3 pt-2 border-t border-[#E0E4EC] dark:border-[#22314D]">
            <div>
              <div className="text-[11px] font-semibold text-[#4B5A73] dark:text-[#B3BFD3]">
                Preço de venda sugerido
              </div>
              <div className="text-lg font-extrabold font-mono-num text-[#0B1F40] dark:text-[#F1F3F8]">
                {brl(simResult.sellingPrice)}
              </div>
              <div className="text-[11px] font-mono-num text-[#0E7A4F] dark:text-[#4CC38A]">
                Lucro unit.: {brl(simResult.unitProfit)} · Markup {simResult.markupPct}%
              </div>
            </div>
            <div>
              <div className="text-[11px] font-semibold text-[#4B5A73] dark:text-[#B3BFD3]">
                Ponto de equilíbrio mensal
              </div>
              <div className="text-lg font-extrabold font-mono-num text-[#0B1F40] dark:text-[#F1F3F8]">
                {simResult.breakEvenUnits} unid.
              </div>
              <div className="text-[11px] font-mono-num text-[#4B5A73] dark:text-[#B3BFD3]">
                Faturamento mínimo: {brl(simResult.breakEvenRevenue)}
              </div>
            </div>
          </div>
        </section>

        {/* Interactive Entrepreneur Quiz */}
        <section className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-start gap-2.5">
              <HelpCircle className="h-5 w-5 text-[#8C6A12] dark:text-[#D4A437] mt-0.5 shrink-0" />
              <div>
                <h4 className="text-sm font-extrabold text-[#0B1F40] dark:text-[#F1F3F8]">
                  Desafio Interativo do Empresário
                </h4>
                <p className="text-xs text-[#4B5A73] dark:text-[#B3BFD3]">
                  Teste conhecimentos práticos de gestão e tributação em 1 minuto.
                </p>
              </div>
            </div>
            <span className="text-xs font-mono-num font-bold text-[#8C6A12] dark:text-[#D4A437] whitespace-nowrap">
              {quizScore}/{ENTREPRENEUR_QUIZ_QUESTIONS.length} pts
            </span>
          </div>

          {quizFinished ? (
            <div className="rounded-xl bg-[#F8FAFD] dark:bg-[#0D192D] border border-[#E0E4EC] dark:border-[#22314D] p-4 space-y-3 text-center">
              <div className="text-base font-extrabold text-[#0B1F40] dark:text-[#F1F3F8]">
                Você acertou {quizScore} de {ENTREPRENEUR_QUIZ_QUESTIONS.length} perguntas!
              </div>
              <p className="text-xs text-[#4B5A73] dark:text-[#B3BFD3]">
                {quizScore >= 4
                  ? 'Excelente domínio de gestão empresarial e rotina fiscal.'
                  : 'Ótimo aquecimento! Revisar esses pontos ajuda a economizar tributos e proteger o caixa.'}
              </p>
              <button
                type="button"
                onClick={handleRestartQuiz}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#0B1F40] dark:bg-[#D4A437] text-white dark:text-[#1A1305] px-4 py-2 text-xs font-bold cursor-pointer"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Jogar novamente
              </button>
            </div>
          ) : (
            <div className="space-y-3">
              <div className="text-[11px] font-semibold text-[#4B5A73] dark:text-[#B3BFD3]">
                Pergunta {quizIndex + 1} de {ENTREPRENEUR_QUIZ_QUESTIONS.length} ·{' '}
                {currentQuestion.topic}
              </div>
              <p className="text-sm font-bold text-[#0B1F40] dark:text-[#F1F3F8] leading-snug">
                {currentQuestion.question}
              </p>
              <div className="space-y-1.5">
                {currentQuestion.options.map((opt, idx) => {
                  const isSelected = selectedAnswer === idx;
                  const isCorrect = idx === currentQuestion.correctIndex;
                  let cls =
                    'border-[#E0E4EC] dark:border-[#22314D] bg-[#F8FAFD] dark:bg-[#0D192D] text-[#0B1F40] dark:text-[#F1F3F8] hover:border-[#8C6A12] dark:hover:border-[#D4A437]';
                  if (selectedAnswer !== null) {
                    if (isCorrect) {
                      cls =
                        'border-[#0E7A4F] bg-[#0E7A4F]/10 text-[#0E7A4F] dark:text-[#4CC38A] font-bold';
                    } else if (isSelected) {
                      cls =
                        'border-[#B03A2E] bg-[#B03A2E]/10 text-[#B03A2E] dark:text-[#F07B6E]';
                    }
                  }
                  return (
                    <button
                      key={opt}
                      type="button"
                      onClick={() => handleSelectQuizOption(idx)}
                      className={`w-full text-left rounded-lg border px-3 py-2 text-xs transition cursor-pointer ${cls}`}
                    >
                      {opt}
                    </button>
                  );
                })}
              </div>

              {selectedAnswer !== null && (
                <div className="pt-2 border-t border-[#E0E4EC] dark:border-[#22314D] flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs text-[#4B5A73] dark:text-[#B3BFD3] flex-1">
                    {currentQuestion.explanation}
                  </p>
                  <button
                    type="button"
                    onClick={handleNextQuestion}
                    className="rounded-xl bg-[#0B1F40] dark:bg-[#D4A437] text-white dark:text-[#1A1305] px-3.5 py-1.5 text-xs font-bold cursor-pointer whitespace-nowrap"
                  >
                    {quizIndex + 1 < ENTREPRENEUR_QUIZ_QUESTIONS.length
                      ? 'Próxima pergunta'
                      : 'Ver resultado'}
                  </button>
                </div>
              )}
            </div>
          )}
        </section>
      </div>

      {/* 3. Client Satisfaction & Feedback Panel */}
      <section className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <MessageSquareHeart className="h-5 w-5 text-[#8C6A12] dark:text-[#D4A437] mt-0.5 shrink-0" />
            <div>
              <h4 className="text-sm font-extrabold text-[#0B1F40] dark:text-[#F1F3F8]">
                Pesquisa Rápida de Satisfação do Cliente
              </h4>
              <p className="text-xs text-[#4B5A73] dark:text-[#B3BFD3]">
                Avalie o atendimento da contabilidade e deixe sugestões para melhorar ainda mais sua experiência.
              </p>
            </div>
          </div>
          {satisfaction.total > 0 && (
            <div className="text-xs font-mono-num text-[#4B5A73] dark:text-[#B3BFD3]">
              Média atual:{' '}
              <strong className="text-[#0B1F40] dark:text-[#F1F3F8]">
                {satisfaction.average.toFixed(1)}/5
              </strong>{' '}
              · {satisfaction.total} avaliação(ões)
            </div>
          )}
        </div>

        {!readOnly && onUpdateState && (
          <form onSubmit={handleSubmitFeedback} className="space-y-3">
            <div className="flex flex-wrap items-center gap-4">
              <div>
                <div className="text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3] mb-1">
                  Sua nota
                </div>
                <div className="flex items-center gap-1" role="group" aria-label="Nota de satisfação">
                  {[1, 2, 3, 4, 5].map((star) => (
                    <button
                      key={star}
                      type="button"
                      aria-label={`Avaliar com ${star} estrela${star > 1 ? 's' : ''}`}
                      onClick={() => {
                        setRating(star);
                        setJustSubmitted(false);
                      }}
                      className="p-1 cursor-pointer transition hover:scale-105"
                    >
                      <Star
                        className={`h-6 w-6 ${
                          star <= rating
                            ? 'fill-[#D4A437] text-[#D4A437]'
                            : 'text-[#CBD5E1] dark:text-[#334155]'
                        }`}
                      />
                    </button>
                  ))}
                  <span className="ml-1.5 text-xs font-mono-num font-bold text-[#0B1F40] dark:text-[#F1F3F8]">
                    {rating}/5
                  </span>
                </div>
              </div>

              <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3] min-w-[200px]">
                Assunto avaliado
                <select
                  value={category}
                  onChange={(e) => setCategory(e.target.value as SatisfactionCategory)}
                  className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-1.5 text-xs font-bold text-[#0B1F40] dark:text-[#F1F3F8]"
                >
                  {(Object.keys(CATEGORY_LABELS) as SatisfactionCategory[]).map((k) => (
                    <option key={k} value={k}>
                      {CATEGORY_LABELS[k]}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <div className="flex flex-wrap items-end gap-2">
              <label className="block flex-1 min-w-[240px] text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
                Comentário ou sugestão (opcional)
                <input
                  type="text"
                  value={comment}
                  onChange={(e) => setComment(e.target.value)}
                  placeholder="Conte o que mais gostou ou o que podemos melhorar..."
                  className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal text-[#0B1F40] dark:text-[#F1F3F8]"
                />
              </label>
              <button
                type="submit"
                className="rounded-xl bg-[#0B1F40] dark:bg-[#D4A437] text-white dark:text-[#1A1305] px-4 py-2 text-xs font-bold hover:brightness-110 cursor-pointer whitespace-nowrap"
              >
                Enviar avaliação
              </button>
            </div>

            {justSubmitted && (
              <div className="text-xs font-bold text-[#0E7A4F] dark:text-[#4CC38A]">
                Avaliação registrada com sucesso! Agradecemos pela confiança.
              </div>
            )}
          </form>
        )}

        {clientFeedbackHistory.length > 0 && (
          <div className="pt-3 border-t border-[#E0E4EC] dark:border-[#22314D] space-y-2">
            <div className="text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
              Avaliações recentes desta empresa
            </div>
            <div className="divide-y divide-[#E0E4EC] dark:divide-[#22314D]">
              {clientFeedbackHistory.map((fb) => (
                <div key={fb.id} className="py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div>
                    <span className="font-mono-num font-bold text-[#8C6A12] dark:text-[#D4A437]">
                      {fb.nota}/5 ★
                    </span>{' '}
                    · <span className="font-semibold text-[#0B1F40] dark:text-[#F1F3F8]">{CATEGORY_LABELS[fb.categoria]}</span>
                    {fb.comentario && (
                      <span className="text-[#4B5A73] dark:text-[#B3BFD3]"> — “{fb.comentario}”</span>
                    )}
                  </div>
                  <span className="font-mono-num text-[11px] text-[#7D8B9F]">
                    {new Date(fb.criadoEm).toLocaleDateString('pt-BR')}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
