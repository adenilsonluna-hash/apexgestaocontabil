import type {
  CrmAutoResponderScheduleConfig,
  CrmBusinessDaySchedule,
  CrmWeekdayKey,
} from '../types/crmApex.js';

export const WEEKDAY_ORDER: CrmWeekdayKey[] = [
  'seg',
  'ter',
  'qua',
  'qui',
  'sex',
  'sab',
  'dom',
];

export const WEEKDAY_META: Record<
  CrmWeekdayKey,
  { short: string; label: string; jsDay: number }
> = {
  dom: { short: 'Dom', label: 'Domingo', jsDay: 0 },
  seg: { short: 'Seg', label: 'Segunda-feira', jsDay: 1 },
  ter: { short: 'Ter', label: 'Terça-feira', jsDay: 2 },
  qua: { short: 'Qua', label: 'Quarta-feira', jsDay: 3 },
  qui: { short: 'Qui', label: 'Quinta-feira', jsDay: 4 },
  sex: { short: 'Sex', label: 'Sexta-feira', jsDay: 5 },
  sab: { short: 'Sáb', label: 'Sábado', jsDay: 6 },
};

const JS_DAY_TO_KEY: CrmWeekdayKey[] = [
  'dom',
  'seg',
  'ter',
  'qua',
  'qui',
  'sex',
  'sab',
];

export type AutoResponderSchedulePresetId =
  | 'comercial_padrao'
  | 'estendido_sabado'
  | 'sempre_ativo';

export interface AutoResponderScheduleGateResult {
  canRespondNow: boolean;
  status: 'permitido' | 'aguardando_intervalo' | 'fora_do_expediente';
  reason: string;
  isWithinBusinessHours: boolean;
  recommendedDelayMs: number;
  remainingWaitSeconds: number;
  nextOpenLabel: string | null;
  shouldSendOutOfHoursNotice: boolean;
}

export function parseTimeToMinutes(hhmm?: string, fallback = 8 * 60): number {
  const match = /^(\d{1,2}):(\d{2})$/.exec(String(hhmm || '').trim());
  if (!match) return fallback;
  const h = Math.max(0, Math.min(23, Number(match[1])));
  const m = Math.max(0, Math.min(59, Number(match[2])));
  return h * 60 + m;
}

export function sanitizeTimeString(hhmm?: string, fallback = '08:00'): string {
  const match = /^(\d{1,2}):(\d{2})$/.exec(String(hhmm || '').trim());
  if (!match) return fallback;
  const h = Math.max(0, Math.min(23, Number(match[1])));
  const m = Math.max(0, Math.min(59, Number(match[2])));
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export function createDefaultWeeklySchedule(): CrmBusinessDaySchedule[] {
  return [
    {
      day: 'seg',
      enabled: true,
      start: '08:00',
      end: '18:00',
      lunchBreakEnabled: false,
      lunchStart: '12:00',
      lunchEnd: '13:30',
    },
    {
      day: 'ter',
      enabled: true,
      start: '08:00',
      end: '18:00',
      lunchBreakEnabled: false,
      lunchStart: '12:00',
      lunchEnd: '13:30',
    },
    {
      day: 'qua',
      enabled: true,
      start: '08:00',
      end: '18:00',
      lunchBreakEnabled: false,
      lunchStart: '12:00',
      lunchEnd: '13:30',
    },
    {
      day: 'qui',
      enabled: true,
      start: '08:00',
      end: '18:00',
      lunchBreakEnabled: false,
      lunchStart: '12:00',
      lunchEnd: '13:30',
    },
    {
      day: 'sex',
      enabled: true,
      start: '08:00',
      end: '18:00',
      lunchBreakEnabled: false,
      lunchStart: '12:00',
      lunchEnd: '13:30',
    },
    {
      day: 'sab',
      enabled: false,
      start: '09:00',
      end: '13:00',
      lunchBreakEnabled: false,
      lunchStart: '12:00',
      lunchEnd: '13:00',
    },
    {
      day: 'dom',
      enabled: false,
      start: '09:00',
      end: '13:00',
      lunchBreakEnabled: false,
      lunchStart: '12:00',
      lunchEnd: '13:00',
    },
  ];
}

export function createDefaultAutoResponderSchedule(
  nowIso = new Date().toISOString(),
): CrmAutoResponderScheduleConfig {
  return {
    minReplyDelaySeconds: 4,
    betweenMessagesSeconds: 20,
    randomizeDelayPct: 15,
    businessHoursOnly: true,
    timezone: 'America/Sao_Paulo',
    outOfHoursAction: 'silenciar',
    outOfHoursMessage:
      'Olá! Nosso atendimento automático opera durante o expediente comercial. Sua mensagem foi registrada e retornaremos assim que o expediente iniciar.',
    schedule: createDefaultWeeklySchedule(),
    updatedAtIso: nowIso,
  };
}

export function normalizeAutoResponderSchedule(
  raw?: Partial<CrmAutoResponderScheduleConfig> | null,
): CrmAutoResponderScheduleConfig {
  const defaults = createDefaultAutoResponderSchedule();
  if (!raw || typeof raw !== 'object') return defaults;

  const rawByDay = new Map<CrmWeekdayKey, Partial<CrmBusinessDaySchedule>>();
  if (Array.isArray(raw.schedule)) {
    for (const item of raw.schedule) {
      if (item && WEEKDAY_ORDER.includes(item.day)) {
        rawByDay.set(item.day, item);
      }
    }
  }

  const schedule: CrmBusinessDaySchedule[] = defaults.schedule.map((def) => {
    const found = rawByDay.get(def.day);
    if (!found) return def;
    const start = sanitizeTimeString(found.start, def.start);
    const end = sanitizeTimeString(found.end, def.end);
    return {
      day: def.day,
      enabled: typeof found.enabled === 'boolean' ? found.enabled : def.enabled,
      start,
      end,
      lunchBreakEnabled: Boolean(found.lunchBreakEnabled),
      lunchStart: sanitizeTimeString(found.lunchStart, def.lunchStart || '12:00'),
      lunchEnd: sanitizeTimeString(found.lunchEnd, def.lunchEnd || '13:30'),
    };
  });

  return {
    minReplyDelaySeconds: Math.max(
      0,
      Math.min(120, Math.round(Number(raw.minReplyDelaySeconds ?? defaults.minReplyDelaySeconds))),
    ),
    betweenMessagesSeconds: Math.max(
      0,
      Math.min(
        3600,
        Math.round(Number(raw.betweenMessagesSeconds ?? defaults.betweenMessagesSeconds)),
      ),
    ),
    randomizeDelayPct: Math.max(
      0,
      Math.min(50, Math.round(Number(raw.randomizeDelayPct ?? defaults.randomizeDelayPct))),
    ),
    businessHoursOnly:
      typeof raw.businessHoursOnly === 'boolean'
        ? raw.businessHoursOnly
        : defaults.businessHoursOnly,
    timezone:
      typeof raw.timezone === 'string' && raw.timezone.trim()
        ? raw.timezone.trim()
        : defaults.timezone,
    outOfHoursAction:
      raw.outOfHoursAction === 'enviar_aviso_unico' ? 'enviar_aviso_unico' : 'silenciar',
    outOfHoursMessage:
      typeof raw.outOfHoursMessage === 'string' && raw.outOfHoursMessage.trim()
        ? raw.outOfHoursMessage.trim()
        : defaults.outOfHoursMessage,
    schedule,
    updatedAtIso: raw.updatedAtIso || defaults.updatedAtIso,
  };
}

export function applyAutoResponderSchedulePreset(
  preset: AutoResponderSchedulePresetId,
  current?: CrmAutoResponderScheduleConfig,
  nowIso = new Date().toISOString(),
): CrmAutoResponderScheduleConfig {
  const base = normalizeAutoResponderSchedule(current);

  if (preset === 'sempre_ativo') {
    return {
      ...base,
      businessHoursOnly: false,
      schedule: base.schedule.map((d) => ({
        ...d,
        enabled: true,
        start: '00:00',
        end: '23:59',
        lunchBreakEnabled: false,
      })),
      updatedAtIso: nowIso,
    };
  }

  if (preset === 'estendido_sabado') {
    return {
      ...base,
      businessHoursOnly: true,
      schedule: base.schedule.map((d) => ({
        ...d,
        enabled: d.day !== 'dom',
        start: d.day === 'sab' ? '09:00' : '08:00',
        end: d.day === 'sab' ? '14:00' : '19:00',
        lunchBreakEnabled: false,
      })),
      updatedAtIso: nowIso,
    };
  }

  // comercial_padrao
  return {
    ...base,
    businessHoursOnly: true,
    schedule: createDefaultWeeklySchedule(),
    updatedAtIso: nowIso,
  };
}

export function copyMondayScheduleToWeekdays(
  schedule: CrmBusinessDaySchedule[],
): CrmBusinessDaySchedule[] {
  const monday = schedule.find((d) => d.day === 'seg');
  if (!monday) return schedule;
  const weekdaySet = new Set<CrmWeekdayKey>(['seg', 'ter', 'qua', 'qui', 'sex']);
  return schedule.map((d) =>
    weekdaySet.has(d.day)
      ? {
          ...d,
          enabled: monday.enabled,
          start: monday.start,
          end: monday.end,
          lunchBreakEnabled: monday.lunchBreakEnabled,
          lunchStart: monday.lunchStart,
          lunchEnd: monday.lunchEnd,
        }
      : d,
  );
}

/**
 * Computes the effective pre-send delay in milliseconds, applying optional jitter
 * so consecutive automated replies feel natural.
 */
export function computeEffectiveAutoReplyDelayMs(
  config: Pick<CrmAutoResponderScheduleConfig, 'minReplyDelaySeconds' | 'randomizeDelayPct'>,
  randomUnit = Math.random(),
): number {
  const baseMs = Math.max(0, config.minReplyDelaySeconds) * 1000;
  if (baseMs === 0 || config.randomizeDelayPct <= 0) return baseMs;
  const clampedUnit = Math.max(0, Math.min(1, randomUnit));
  const spread = config.randomizeDelayPct / 100;
  // Centered in [1 - spread, 1 + spread]
  const factor = 1 + (clampedUnit * 2 - 1) * spread;
  return Math.max(0, Math.round(baseMs * factor));
}

export function findNextOpenWindowLabel(
  schedule: CrmBusinessDaySchedule[],
  nowDate: Date,
): string | null {
  const byDay = new Map(schedule.map((d) => [d.day, d]));
  const currentJsDay = nowDate.getDay();
  const currentMinutes = nowDate.getHours() * 60 + nowDate.getMinutes();

  for (let offset = 0; offset <= 7; offset += 1) {
    const candidateJsDay = (currentJsDay + offset) % 7;
    const key = JS_DAY_TO_KEY[candidateJsDay];
    const dayCfg = byDay.get(key);
    if (!dayCfg || !dayCfg.enabled) continue;

    const startMin = parseTimeToMinutes(dayCfg.start, 8 * 60);
    const endMin = parseTimeToMinutes(dayCfg.end, 18 * 60);
    if (endMin <= startMin) continue;

    if (offset === 0) {
      if (currentMinutes < startMin) {
        return `Hoje às ${dayCfg.start}`;
      }
      if (dayCfg.lunchBreakEnabled) {
        const lStart = parseTimeToMinutes(dayCfg.lunchStart, 12 * 60);
        const lEnd = parseTimeToMinutes(dayCfg.lunchEnd, 13 * 60 + 30);
        if (currentMinutes >= lStart && currentMinutes < lEnd && lEnd < endMin) {
          return `Hoje às ${dayCfg.lunchEnd}`;
        }
      }
      continue;
    }

    const dayLabel = offset === 1 ? 'Amanhã' : WEEKDAY_META[key].label;
    return `${dayLabel} às ${dayCfg.start}`;
  }

  return null;
}

/**
 * Evaluates whether the Auto-Responder is allowed to reply at `nowDate`, enforcing:
 *  1. Company business hours (day of week, start..end, optional lunch break)
 *  2. Minimum wait interval between automated messages to the same contact
 */
export function evaluateAutoResponderScheduleGate(
  rawConfig: Partial<CrmAutoResponderScheduleConfig> | null | undefined,
  options?: {
    nowDate?: Date;
    lastAutoReplyToContactMs?: number | null;
    randomUnit?: number;
  },
): AutoResponderScheduleGateResult {
  const config = normalizeAutoResponderSchedule(rawConfig);
  const nowDate = options?.nowDate ?? new Date();
  const nowMs = nowDate.getTime();
  const recommendedDelayMs = computeEffectiveAutoReplyDelayMs(config, options?.randomUnit);

  const dayKey = JS_DAY_TO_KEY[nowDate.getDay()];
  const dayCfg = config.schedule.find((d) => d.day === dayKey);
  const nowMinutes = nowDate.getHours() * 60 + nowDate.getMinutes();

  let isWithinBusinessHours = true;
  let closedReason = '';

  if (config.businessHoursOnly) {
    if (!dayCfg || !dayCfg.enabled) {
      isWithinBusinessHours = false;
      closedReason = `Fora do expediente (${WEEKDAY_META[dayKey].label} sem atendimento).`;
    } else {
      const startMin = parseTimeToMinutes(dayCfg.start, 8 * 60);
      const endMin = parseTimeToMinutes(dayCfg.end, 18 * 60);
      if (nowMinutes < startMin || nowMinutes >= endMin) {
        isWithinBusinessHours = false;
        closedReason = `Fora do expediente comercial (${WEEKDAY_META[dayKey].short}: ${dayCfg.start}–${dayCfg.end}).`;
      } else if (dayCfg.lunchBreakEnabled) {
        const lStart = parseTimeToMinutes(dayCfg.lunchStart, 12 * 60);
        const lEnd = parseTimeToMinutes(dayCfg.lunchEnd, 13 * 60 + 30);
        if (lEnd > lStart && nowMinutes >= lStart && nowMinutes < lEnd) {
          isWithinBusinessHours = false;
          closedReason = `Intervalo de almoço ativo (${dayCfg.lunchStart}–${dayCfg.lunchEnd}).`;
        }
      }
    }
  }

  if (!isWithinBusinessHours) {
    const nextOpenLabel = findNextOpenWindowLabel(config.schedule, nowDate);
    return {
      canRespondNow: false,
      status: 'fora_do_expediente',
      reason: nextOpenLabel
        ? `${closedReason} Próximo expediente: ${nextOpenLabel}.`
        : closedReason,
      isWithinBusinessHours: false,
      recommendedDelayMs,
      remainingWaitSeconds: 0,
      nextOpenLabel,
      shouldSendOutOfHoursNotice: config.outOfHoursAction === 'enviar_aviso_unico',
    };
  }

  // Enforce minimum wait interval between consecutive automated messages
  const lastMs = options?.lastAutoReplyToContactMs;
  if (
    config.betweenMessagesSeconds > 0 &&
    typeof lastMs === 'number' &&
    Number.isFinite(lastMs)
  ) {
    const elapsedMs = nowMs - lastMs;
    const minGapMs = config.betweenMessagesSeconds * 1000;
    if (elapsedMs >= 0 && elapsedMs < minGapMs) {
      const remainingWaitSeconds = Math.ceil((minGapMs - elapsedMs) / 1000);
      return {
        canRespondNow: false,
        status: 'aguardando_intervalo',
        reason: `Intervalo de espera ativo: aguarde ${remainingWaitSeconds}s antes da próxima mensagem automática para este contato.`,
        isWithinBusinessHours: true,
        recommendedDelayMs,
        remainingWaitSeconds,
        nextOpenLabel: null,
        shouldSendOutOfHoursNotice: false,
      };
    }
  }

  return {
    canRespondNow: true,
    status: 'permitido',
    reason: config.businessHoursOnly
      ? `Dentro do expediente (${WEEKDAY_META[dayKey].short} ${dayCfg?.start || '08:00'}–${dayCfg?.end || '18:00'}) · espera de ${config.minReplyDelaySeconds}s.`
      : `Ativo 24h · espera de ${config.minReplyDelaySeconds}s antes do envio.`,
    isWithinBusinessHours: true,
    recommendedDelayMs,
    remainingWaitSeconds: 0,
    nextOpenLabel: null,
    shouldSendOutOfHoursNotice: false,
  };
}

export function computeScheduleTimelineBar(
  start: string,
  end: string,
): { leftPct: number; widthPct: number } {
  const s = parseTimeToMinutes(start, 8 * 60);
  const e = parseTimeToMinutes(end, 18 * 60);
  const totalDay = 24 * 60;
  const leftPct = Math.max(0, Math.min(100, (s / totalDay) * 100));
  const widthPct = e > s ? Math.max(2, Math.min(100 - leftPct, ((e - s) / totalDay) * 100)) : 0;
  return { leftPct, widthPct };
}
