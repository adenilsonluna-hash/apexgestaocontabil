import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyAutoResponderSchedulePreset,
  computeEffectiveAutoReplyDelayMs,
  computeScheduleTimelineBar,
  copyMondayScheduleToWeekdays,
  createDefaultAutoResponderSchedule,
  evaluateAutoResponderScheduleGate,
  normalizeAutoResponderSchedule,
} from './crmAutoResponderSchedule';

test('evaluateAutoResponderScheduleGate allows replies during weekday business hours and blocks outside hours', () => {
  const config = createDefaultAutoResponderSchedule();

  // Monday 10:30 local time -> allowed
  const mondayMorning = new Date(2026, 11, 7, 10, 30, 0); // Dec 7, 2026 is Monday
  const allowed = evaluateAutoResponderScheduleGate(config, {
    nowDate: mondayMorning,
    randomUnit: 0.5,
  });
  assert.equal(allowed.canRespondNow, true);
  assert.equal(allowed.status, 'permitido');
  assert.equal(allowed.recommendedDelayMs, 4000);

  // Monday 21:00 local time -> blocked (outside 08:00-18:00)
  const mondayNight = new Date(2026, 11, 7, 21, 0, 0);
  const afterHours = evaluateAutoResponderScheduleGate(config, { nowDate: mondayNight });
  assert.equal(afterHours.canRespondNow, false);
  assert.equal(afterHours.status, 'fora_do_expediente');
  assert.match(afterHours.nextOpenLabel || '', /Amanhã às 08:00/);

  // Sunday 14:00 -> blocked, next open is Monday 08:00
  const sundayAfternoon = new Date(2026, 11, 6, 14, 0, 0); // Dec 6, 2026 is Sunday
  const sundayRes = evaluateAutoResponderScheduleGate(config, { nowDate: sundayAfternoon });
  assert.equal(sundayRes.canRespondNow, false);
  assert.equal(sundayRes.status, 'fora_do_expediente');
  assert.match(sundayRes.nextOpenLabel || '', /Amanhã às 08:00/);
});

test('evaluateAutoResponderScheduleGate enforces lunch break and minimum wait interval between messages', () => {
  const base = createDefaultAutoResponderSchedule();
  const withLunch = {
    ...base,
    betweenMessagesSeconds: 30,
    schedule: base.schedule.map((d) =>
      d.day === 'seg'
        ? { ...d, lunchBreakEnabled: true, lunchStart: '12:00', lunchEnd: '13:30' }
        : d,
    ),
  };

  // Monday 12:30 -> lunch pause
  const lunchTime = new Date(2026, 11, 7, 12, 30, 0);
  const lunchGate = evaluateAutoResponderScheduleGate(withLunch, { nowDate: lunchTime });
  assert.equal(lunchGate.canRespondNow, false);
  assert.equal(lunchGate.status, 'fora_do_expediente');
  assert.match(lunchGate.nextOpenLabel || '', /Hoje às 13:30/);

  // Monday 14:00, last reply was 10 seconds ago -> must wait 20s more
  const afternoon = new Date(2026, 11, 7, 14, 0, 0);
  const waitGate = evaluateAutoResponderScheduleGate(withLunch, {
    nowDate: afternoon,
    lastAutoReplyToContactMs: afternoon.getTime() - 10_000,
  });
  assert.equal(waitGate.canRespondNow, false);
  assert.equal(waitGate.status, 'aguardando_intervalo');
  assert.equal(waitGate.remainingWaitSeconds, 20);

  // Monday 14:00, last reply was 35 seconds ago -> allowed
  const readyGate = evaluateAutoResponderScheduleGate(withLunch, {
    nowDate: afternoon,
    lastAutoReplyToContactMs: afternoon.getTime() - 35_000,
  });
  assert.equal(readyGate.canRespondNow, true);
  assert.equal(readyGate.status, 'permitido');
});

test('presets, Monday-to-weekdays copy, jitter delay, and timeline bar work accurately', () => {
  const alwaysOn = applyAutoResponderSchedulePreset('sempre_ativo');
  assert.equal(alwaysOn.businessHoursOnly, false);

  const sundayMidnight = new Date(2026, 11, 6, 23, 30, 0);
  assert.equal(
    evaluateAutoResponderScheduleGate(alwaysOn, { nowDate: sundayMidnight }).canRespondNow,
    true,
  );

  const base = normalizeAutoResponderSchedule({ minReplyDelaySeconds: 10, randomizeDelayPct: 20 });
  assert.equal(computeEffectiveAutoReplyDelayMs(base, 0), 8000);
  assert.equal(computeEffectiveAutoReplyDelayMs(base, 1), 12000);

  const editedMon = base.schedule.map((d) =>
    d.day === 'seg' ? { ...d, start: '09:30', end: '17:30' } : d,
  );
  const copied = copyMondayScheduleToWeekdays(editedMon);
  assert.equal(copied.find((d) => d.day === 'sex')?.start, '09:30');
  assert.equal(copied.find((d) => d.day === 'sex')?.end, '17:30');
  assert.equal(copied.find((d) => d.day === 'sab')?.enabled, false);

  const bar = computeScheduleTimelineBar('08:00', '18:00');
  assert.ok(bar.leftPct > 33 && bar.leftPct < 34);
  assert.ok(bar.widthPct > 41 && bar.widthPct < 42);
});
