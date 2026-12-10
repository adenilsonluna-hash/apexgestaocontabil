import React, { useMemo, useState } from 'react';
import {
  CalendarClock,
  CheckCircle2,
  Clock,
  Copy,
  MoonStar,
  Play,
  ShieldAlert,
  Timer,
} from 'lucide-react';
import type {
  CrmAutoResponderScheduleConfig,
  CrmBusinessDaySchedule,
  CrmWeekdayKey,
} from '../../types/crmApex';
import {
  applyAutoResponderSchedulePreset,
  computeScheduleTimelineBar,
  copyMondayScheduleToWeekdays,
  evaluateAutoResponderScheduleGate,
  normalizeAutoResponderSchedule,
  WEEKDAY_META,
  WEEKDAY_ORDER,
} from '../../utils/crmAutoResponderSchedule';

interface CrmAutoResponderSchedulePanelProps {
  scheduleConfig?: CrmAutoResponderScheduleConfig;
  onChange: (next: CrmAutoResponderScheduleConfig) => void;
  onNotify: (msg: string, isOk?: boolean) => void;
}

const TEST_DAY_TO_DATE_DAY: Record<CrmWeekdayKey, number> = {
  dom: 6, // Dec 6, 2026 = Sunday
  seg: 7, // Dec 7, 2026 = Monday
  ter: 8,
  qua: 9,
  qui: 10,
  sex: 11,
  sab: 12,
};

export const CrmAutoResponderSchedulePanel: React.FC<CrmAutoResponderSchedulePanelProps> = ({
  scheduleConfig,
  onChange,
  onNotify,
}) => {
  const config = useMemo(
    () => normalizeAutoResponderSchedule(scheduleConfig),
    [scheduleConfig],
  );

  // Interactive schedule tester
  const [testDay, setTestDay] = useState<CrmWeekdayKey>('dom');
  const [testTime, setTestTime] = useState('21:30');
  const [testSecondsSinceLast, setTestSecondsSinceLast] = useState(120);

  const liveGate = useMemo(
    () => evaluateAutoResponderScheduleGate(config, { nowDate: new Date(), randomUnit: 0.5 }),
    [config],
  );

  const simulatedGate = useMemo(() => {
    const [hh, mm] = testTime.split(':').map((n) => Number(n) || 0);
    const simulatedDate = new Date(2026, 11, TEST_DAY_TO_DATE_DAY[testDay], hh, mm, 0);
    const lastMs =
      testSecondsSinceLast >= 0 ? simulatedDate.getTime() - testSecondsSinceLast * 1000 : null;
    return evaluateAutoResponderScheduleGate(config, {
      nowDate: simulatedDate,
      lastAutoReplyToContactMs: lastMs,
      randomUnit: 0.5,
    });
  }, [config, testDay, testTime, testSecondsSinceLast]);

  const updateConfig = (patch: Partial<CrmAutoResponderScheduleConfig>) => {
    onChange({
      ...config,
      ...patch,
      updatedAtIso: new Date().toISOString(),
    });
  };

  const updateDay = (day: CrmWeekdayKey, patch: Partial<CrmBusinessDaySchedule>) => {
    onChange({
      ...config,
      schedule: config.schedule.map((item) =>
        item.day === day ? { ...item, ...patch } : item,
      ),
      updatedAtIso: new Date().toISOString(),
    });
  };

  const handleApplyPreset = (presetId: 'comercial_padrao' | 'estendido_sabado' | 'sempre_ativo') => {
    const next = applyAutoResponderSchedulePreset(presetId, config);
    onChange(next);
    const label =
      presetId === 'comercial_padrao'
        ? 'Expediente Comercial (Seg–Sex 08:00–18:00)'
        : presetId === 'estendido_sabado'
          ? 'Expediente Estendido (Seg–Sáb)'
          : 'Atendimento 24h (Sempre Ativo)';
    onNotify(`Horário de funcionamento atualizado: ${label}.`, true);
  };

  const handleCopyMonday = () => {
    onChange({
      ...config,
      schedule: copyMondayScheduleToWeekdays(config.schedule),
      updatedAtIso: new Date().toISOString(),
    });
    onNotify('Horário de segunda-feira copiado para toda a semana útil (Seg–Sex).', true);
  };

  const enabledDaysCount = config.schedule.filter((d) => d.enabled).length;

  return (
    <section
      className="apex-crm-card rounded-2xl overflow-hidden"
      data-testid="ar-schedule-panel"
    >
      {/* Header Bar */}
      <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 bg-slate-50/90 dark:bg-[#0E1729] flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <CalendarClock className="h-4 w-4 text-teal-600 dark:text-teal-400 shrink-0" />
            <h3 className="text-sm font-extrabold text-slate-900 dark:text-slate-100">
              Intervalos de Espera &amp; Horário de Funcionamento
            </h3>
            <span
              data-testid="ar-schedule-live-status"
              className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-bold transition-colors duration-300 ${
                liveGate.isWithinBusinessHours
                  ? 'border-emerald-300 dark:border-emerald-400/45 bg-emerald-50 dark:bg-emerald-500/15 text-emerald-800 dark:text-emerald-200'
                  : 'border-amber-300 dark:border-amber-400/45 bg-amber-50 dark:bg-amber-500/15 text-amber-800 dark:text-amber-200'
              }`}
            >
              {liveGate.isWithinBusinessHours ? (
                <CheckCircle2 className="h-3 w-3 shrink-0" />
              ) : (
                <MoonStar className="h-3 w-3 shrink-0" />
              )}
              <span>
                {liveGate.isWithinBusinessHours
                  ? 'Dentro do expediente · Bot ativo'
                  : 'Fora do expediente · Bot em pausa'}
              </span>
            </span>
          </div>
          <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-300">
            Defina pausas humanizadas entre mensagens automáticas e limite a atuação do bot ao expediente comercial ({enabledDaysCount} dia(s) ativo(s)).
          </p>
        </div>

        <label className="inline-flex items-center gap-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0B1120] px-3.5 py-2 text-xs font-bold text-slate-800 dark:text-slate-100 cursor-pointer shrink-0">
          <input
            type="checkbox"
            checked={config.businessHoursOnly}
            onChange={(e) => updateConfig({ businessHoursOnly: e.target.checked })}
            data-testid="ar-business-hours-only-toggle"
            className="h-4 w-4 accent-teal-600 cursor-pointer"
          />
          <span>Atuar apenas no expediente comercial</span>
        </label>
      </div>

      <div className="p-5 space-y-5">
        {/* 1. Wait Intervals Between Automated Messages */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-3.5">
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#0B1120] p-3.5 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="ar-min-reply-delay"
                className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-800 dark:text-slate-100"
              >
                <Timer className="h-3.5 w-3.5 text-teal-600 dark:text-teal-400" />
                <span>Espera antes de responder</span>
              </label>
              <span
                className="font-mono-num tabular-nums text-xs font-extrabold text-teal-700 dark:text-teal-300"
                data-testid="ar-min-delay-value"
              >
                {config.minReplyDelaySeconds}s
              </span>
            </div>
            <input
              id="ar-min-reply-delay"
              type="range"
              min={0}
              max={60}
              step={1}
              value={config.minReplyDelaySeconds}
              onChange={(e) =>
                updateConfig({ minReplyDelaySeconds: Number(e.target.value) || 0 })
              }
              data-testid="ar-min-delay-slider"
              className="w-full accent-teal-600 cursor-pointer"
            />
            <p className="text-[11px] text-slate-600 dark:text-slate-400">
              Simula digitação humana antes de disparar a resposta automática (recomendado: 3–8s).
            </p>
          </div>

          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#0B1120] p-3.5 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="ar-between-messages"
                className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-800 dark:text-slate-100"
              >
                <Clock className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400" />
                <span>Intervalo entre mensagens</span>
              </label>
              <span
                className="font-mono-num tabular-nums text-xs font-extrabold text-sky-700 dark:text-sky-300"
                data-testid="ar-between-msg-value"
              >
                {config.betweenMessagesSeconds}s
              </span>
            </div>
            <input
              id="ar-between-messages"
              type="range"
              min={0}
              max={300}
              step={5}
              value={config.betweenMessagesSeconds}
              onChange={(e) =>
                updateConfig({ betweenMessagesSeconds: Number(e.target.value) || 0 })
              }
              data-testid="ar-between-msg-slider"
              className="w-full accent-sky-600 cursor-pointer"
            />
            <p className="text-[11px] text-slate-600 dark:text-slate-400">
              Pausa mínima obrigatória entre duas respostas automáticas seguidas ao mesmo contato.
            </p>
          </div>

          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#0B1120] p-3.5 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="ar-jitter-pct"
                className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-800 dark:text-slate-100"
              >
                <ShieldAlert className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400" />
                <span>Variação anti-bloqueio</span>
              </label>
              <span className="font-mono-num tabular-nums text-xs font-extrabold text-amber-700 dark:text-amber-300">
                ±{config.randomizeDelayPct}%
              </span>
            </div>
            <input
              id="ar-jitter-pct"
              type="range"
              min={0}
              max={40}
              step={5}
              value={config.randomizeDelayPct}
              onChange={(e) =>
                updateConfig({ randomizeDelayPct: Number(e.target.value) || 0 })
              }
              data-testid="ar-jitter-slider"
              className="w-full accent-amber-500 cursor-pointer"
            />
            <p className="text-[11px] text-slate-600 dark:text-slate-400">
              Aplica pequena variação aleatória no tempo de resposta para manter naturalidade.
            </p>
          </div>
        </div>

        {/* 2. Business Hours Editor */}
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h4 className="text-xs font-extrabold text-slate-900 dark:text-slate-100">
                Editor de Horário de Funcionamento (Expediente Comercial)
              </h4>
              <p className="text-[11px] text-slate-600 dark:text-slate-400">
                Ative os dias úteis, ajuste abertura/fechamento e opcionalmente configure pausa de almoço.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => handleApplyPreset('comercial_padrao')}
                data-testid="ar-preset-comercial"
                className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0B1120] px-2.5 py-1.5 text-[11px] font-bold text-slate-700 dark:text-slate-200 hover:border-teal-500 dark:hover:border-teal-400 transition cursor-pointer whitespace-nowrap"
              >
                Seg–Sex · 08h–18h
              </button>
              <button
                type="button"
                onClick={() => handleApplyPreset('estendido_sabado')}
                data-testid="ar-preset-sabado"
                className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0B1120] px-2.5 py-1.5 text-[11px] font-bold text-slate-700 dark:text-slate-200 hover:border-teal-500 dark:hover:border-teal-400 transition cursor-pointer whitespace-nowrap"
              >
                Seg–Sáb · 08h–19h
              </button>
              <button
                type="button"
                onClick={() => handleApplyPreset('sempre_ativo')}
                data-testid="ar-preset-24h"
                className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0B1120] px-2.5 py-1.5 text-[11px] font-bold text-slate-700 dark:text-slate-200 hover:border-teal-500 dark:hover:border-teal-400 transition cursor-pointer whitespace-nowrap"
              >
                24h Sempre Ativo
              </button>
              <button
                type="button"
                onClick={handleCopyMonday}
                data-testid="ar-copy-monday-btn"
                className="inline-flex items-center gap-1 rounded-lg border border-teal-300 dark:border-teal-500/45 bg-teal-50 dark:bg-teal-500/15 px-2.5 py-1.5 text-[11px] font-bold text-teal-800 dark:text-teal-200 hover:bg-teal-100 dark:hover:bg-teal-500/25 transition cursor-pointer whitespace-nowrap"
              >
                <Copy className="h-3 w-3" />
                <span>Copiar Seg → Úteis</span>
              </button>
            </div>
          </div>

          <div
            className={`rounded-xl border border-slate-200 dark:border-slate-800 divide-y divide-slate-200/80 dark:divide-slate-800 overflow-hidden transition-opacity duration-200 ${
              config.businessHoursOnly ? 'opacity-100' : 'opacity-65'
            }`}
          >
            {WEEKDAY_ORDER.map((dayKey) => {
              const item = config.schedule.find((d) => d.day === dayKey)!;
              const meta = WEEKDAY_META[dayKey];
              const bar = computeScheduleTimelineBar(item.start, item.end);
              const lunchBar =
                item.lunchBreakEnabled && item.lunchStart && item.lunchEnd
                  ? computeScheduleTimelineBar(item.lunchStart, item.lunchEnd)
                  : null;

              return (
                <div
                  key={dayKey}
                  data-testid={`ar-day-row-${dayKey}`}
                  className="px-3.5 py-2.5 bg-white dark:bg-[#111A2E] grid grid-cols-1 md:grid-cols-12 gap-2.5 items-center"
                >
                  {/* Day Toggle */}
                  <div className="md:col-span-3 flex items-center gap-2.5">
                    <input
                      id={`ar-day-toggle-${dayKey}`}
                      type="checkbox"
                      checked={item.enabled}
                      onChange={(e) => updateDay(dayKey, { enabled: e.target.checked })}
                      data-testid={`ar-day-toggle-${dayKey}`}
                      className="h-4 w-4 accent-teal-600 cursor-pointer shrink-0"
                    />
                    <label
                      htmlFor={`ar-day-toggle-${dayKey}`}
                      className="text-xs font-bold text-slate-900 dark:text-slate-100 cursor-pointer select-none"
                    >
                      {meta.label}
                    </label>
                  </div>

                  {/* Start / End Time Inputs */}
                  <div className="md:col-span-4 flex flex-wrap items-center gap-2 text-xs">
                    {item.enabled ? (
                      <>
                        <input
                          type="time"
                          aria-label={`Início ${meta.label}`}
                          value={item.start}
                          onChange={(e) => updateDay(dayKey, { start: e.target.value })}
                          data-testid={`ar-day-start-${dayKey}`}
                          className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-2 py-1 text-xs font-mono-num tabular-nums text-slate-900 dark:text-slate-100"
                        />
                        <span className="text-slate-500 dark:text-slate-400">até</span>
                        <input
                          type="time"
                          aria-label={`Fim ${meta.label}`}
                          value={item.end}
                          onChange={(e) => updateDay(dayKey, { end: e.target.value })}
                          data-testid={`ar-day-end-${dayKey}`}
                          className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-2 py-1 text-xs font-mono-num tabular-nums text-slate-900 dark:text-slate-100"
                        />
                      </>
                    ) : (
                      <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                        Sem expediente (bot em pausa)
                      </span>
                    )}
                  </div>

                  {/* Optional Lunch Break */}
                  <div className="md:col-span-3 flex flex-wrap items-center gap-1.5 text-[11px]">
                    {item.enabled && (
                      <>
                        <label className="inline-flex items-center gap-1 text-slate-600 dark:text-slate-300 cursor-pointer whitespace-nowrap">
                          <input
                            type="checkbox"
                            checked={Boolean(item.lunchBreakEnabled)}
                            onChange={(e) =>
                              updateDay(dayKey, { lunchBreakEnabled: e.target.checked })
                            }
                            data-testid={`ar-day-lunch-${dayKey}`}
                            className="accent-amber-500 cursor-pointer"
                          />
                          <span>Almoço</span>
                        </label>
                        {item.lunchBreakEnabled && (
                          <div className="flex items-center gap-1">
                            <input
                              type="time"
                              aria-label={`Início almoço ${meta.label}`}
                              value={item.lunchStart || '12:00'}
                              onChange={(e) => updateDay(dayKey, { lunchStart: e.target.value })}
                              className="rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-1.5 py-0.5 text-[11px] font-mono-num text-slate-900 dark:text-slate-100"
                            />
                            <span className="text-slate-400">–</span>
                            <input
                              type="time"
                              aria-label={`Fim almoço ${meta.label}`}
                              value={item.lunchEnd || '13:30'}
                              onChange={(e) => updateDay(dayKey, { lunchEnd: e.target.value })}
                              className="rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-1.5 py-0.5 text-[11px] font-mono-num text-slate-900 dark:text-slate-100"
                            />
                          </div>
                        )}
                      </>
                    )}
                  </div>

                  {/* Visual 24h Window Bar */}
                  <div className="md:col-span-2 hidden md:block">
                    <div
                      className="relative h-2 w-full rounded-full bg-slate-100 dark:bg-[#0B1120] overflow-hidden"
                      title={
                        item.enabled
                          ? `${meta.short}: ${item.start}–${item.end}`
                          : `${meta.short}: Fechado`
                      }
                    >
                      {item.enabled && bar.widthPct > 0 && (
                        <div
                          className="absolute top-0 bottom-0 rounded-full bg-teal-500 dark:bg-teal-400 transition-all duration-300"
                          style={{ left: `${bar.leftPct}%`, width: `${bar.widthPct}%` }}
                        />
                      )}
                      {item.enabled && lunchBar && lunchBar.widthPct > 0 && (
                        <div
                          className="absolute top-0 bottom-0 bg-amber-300 dark:bg-amber-400/80"
                          style={{ left: `${lunchBar.leftPct}%`, width: `${lunchBar.widthPct}%` }}
                        />
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* 3. Out-of-Hours Action & Live Schedule Simulator */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start pt-1">
          <div className="lg:col-span-6 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#0B1120] p-3.5 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-bold text-slate-800 dark:text-slate-100">
                Comportamento fora do expediente
              </span>
              <select
                value={config.outOfHoursAction}
                onChange={(e) =>
                  updateConfig({
                    outOfHoursAction: e.target.value as 'silenciar' | 'enviar_aviso_unico',
                  })
                }
                data-testid="ar-out-of-hours-action"
                className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111A2E] px-2.5 py-1.5 text-xs font-semibold text-slate-800 dark:text-slate-100 cursor-pointer"
              >
                <option value="silenciar">Silenciar bot até o próximo expediente</option>
                <option value="enviar_aviso_unico">Enviar 1 aviso de ausência</option>
              </select>
            </div>
            {config.outOfHoursAction === 'enviar_aviso_unico' && (
              <textarea
                rows={2}
                value={config.outOfHoursMessage}
                onChange={(e) => updateConfig({ outOfHoursMessage: e.target.value })}
                data-testid="ar-out-of-hours-message"
                placeholder="Mensagem automática enviada fora do horário comercial..."
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111A2E] p-2.5 text-xs text-slate-900 dark:text-slate-100 leading-relaxed"
              />
            )}
          </div>

          {/* Interactive Schedule & Wait Interval Tester */}
          <div
            className="lg:col-span-6 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#0B1120] p-3.5 space-y-2.5"
            data-testid="ar-schedule-tester"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-800 dark:text-slate-100">
                <Play className="h-3.5 w-3.5 text-teal-600 dark:text-teal-400" />
                <span>Testar Regra de Expediente e Intervalo</span>
              </span>
            </div>

            <div className="grid grid-cols-3 gap-2">
              <select
                aria-label="Dia simulado"
                value={testDay}
                onChange={(e) => setTestDay(e.target.value as CrmWeekdayKey)}
                data-testid="ar-test-day-select"
                className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111A2E] px-2 py-1.5 text-xs text-slate-900 dark:text-slate-100 cursor-pointer"
              >
                {WEEKDAY_ORDER.map((d) => (
                  <option key={d} value={d}>
                    {WEEKDAY_META[d].label}
                  </option>
                ))}
              </select>

              <input
                type="time"
                aria-label="Horário simulado"
                value={testTime}
                onChange={(e) => setTestTime(e.target.value)}
                data-testid="ar-test-time-input"
                className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111A2E] px-2 py-1.5 text-xs font-mono-num text-slate-900 dark:text-slate-100"
              />

              <select
                aria-label="Tempo desde a última resposta"
                value={testSecondsSinceLast}
                onChange={(e) => setTestSecondsSinceLast(Number(e.target.value))}
                data-testid="ar-test-elapsed-select"
                className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111A2E] px-2 py-1.5 text-xs text-slate-900 dark:text-slate-100 cursor-pointer"
              >
                <option value={120}>Sem envio recente</option>
                <option value={5}>Enviou há 5s</option>
                <option value={15}>Enviou há 15s</option>
                <option value={45}>Enviou há 45s</option>
              </select>
            </div>

            <div
              data-testid="ar-schedule-test-result"
              className={`rounded-lg border px-3 py-2 text-xs font-semibold transition-colors duration-300 ${
                simulatedGate.status === 'permitido'
                  ? 'border-emerald-300 dark:border-emerald-400/45 bg-emerald-50 dark:bg-emerald-500/15 text-emerald-900 dark:text-emerald-200'
                  : simulatedGate.status === 'aguardando_intervalo'
                    ? 'border-sky-300 dark:border-sky-400/45 bg-sky-50 dark:bg-sky-500/15 text-sky-900 dark:text-sky-200'
                    : 'border-amber-300 dark:border-amber-400/45 bg-amber-50 dark:bg-amber-500/15 text-amber-900 dark:text-amber-200'
              }`}
            >
              {simulatedGate.reason}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
};
