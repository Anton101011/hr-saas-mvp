// Pure time-and-attendance engine (Brazil CLT first). No I/O: every input is passed in, so results are reproducible.
// Legal defaults are configuration, not law: each tenant rule set carries a legal-review flag until counsel confirms it.

export type RosterKind = 'WORK' | 'REST' | 'DSR' | 'HOLIDAY' | 'COMPENSATION';
export type DayStatus = 'NORMAL' | 'IRREGULAR' | 'ABSENT' | 'MISSING_MARK' | 'REST' | 'HOLIDAY' | 'LEAVE' | 'UNSCHEDULED';
export type ViolationCode = 'INTERJORNADA' | 'INTRAJORNADA' | 'EXCESS_OVERTIME' | 'ODD_MARKS' | 'WORK_ON_REST_DAY' | 'CONSECUTIVE_DAYS' | 'NO_SUNDAY_REST' | 'WEEKLY_OVER_CONTRACT';

export interface BreakRule { overMinutes: number; minBreakMinutes: number }
export interface RuleParams {
  markToleranceMinutes: number;
  dailyToleranceMinutes: number;
  nightStartMinute: number;
  nightEndMinute: number;
  nightHourSeconds: number;
  extendNightAfterFullNight: boolean;
  minInterjornadaMinutes: number;
  breakRules: BreakRule[];
  preAssignedBreak: boolean;
  maxDailyOvertimeMinutes: number;
  weeklyLimitMinutes: number;
  maxConsecutiveWorkDays: number;
  sundayRestEveryWeeks: number;
  shiftWindowBeforeMinutes: number;
  shiftWindowAfterMinutes: number;
  continuationMaxMinutes: number;
  duplicateMarkSeconds: number;
  /** Banco de horas (art. 59): credit per overtime minute in percent, usually fixed by the CCT. */
  timeBankCreditPercent: number;
  timeBankRestDayWork: boolean;
  timeBankDebitShortfall: boolean;
  timeBankMaxNegativeMinutes: number;
  /** Pay premiums handed to payroll; CCTs usually raise the CLT floors (CF art. 7 XVI: 50%, CLT art. 73: 20%). */
  overtimePremiumPercent: number;
  /** Daily overtime beyond this many minutes earns the second-tier premium; 0 disables the tier. */
  overtimeTier2AfterMinutes: number;
  overtimeTier2PremiumPercent: number;
  /** Work on rest days and holidays that is not compensated (TST Súmula 146: paid in double). */
  restDayPremiumPercent: number;
  nightPremiumPercent: number;
}

/** CLT defaults: art. 58 §1 (5/10 min), art. 73 (22h–5h, 52m30s hour), art. 66 (11h), art. 71 (1h / 15 min), art. 59 (2h extra), art. 67 (weekly rest). */
export const BR_CLT_DEFAULTS: Readonly<RuleParams> = Object.freeze({
  markToleranceMinutes: 5,
  dailyToleranceMinutes: 10,
  nightStartMinute: 22 * 60,
  nightEndMinute: 5 * 60,
  nightHourSeconds: 3150,
  extendNightAfterFullNight: true,
  minInterjornadaMinutes: 11 * 60,
  breakRules: [{ overMinutes: 360, minBreakMinutes: 60 }, { overMinutes: 240, minBreakMinutes: 15 }],
  preAssignedBreak: false,
  maxDailyOvertimeMinutes: 120,
  weeklyLimitMinutes: 44 * 60,
  maxConsecutiveWorkDays: 6,
  sundayRestEveryWeeks: 7,
  shiftWindowBeforeMinutes: 240,
  shiftWindowAfterMinutes: 480,
  continuationMaxMinutes: 16 * 60,
  duplicateMarkSeconds: 60,
  timeBankCreditPercent: 100,
  timeBankRestDayWork: false,
  timeBankDebitShortfall: true,
  timeBankMaxNegativeMinutes: 0,
  overtimePremiumPercent: 50,
  overtimeTier2AfterMinutes: 0,
  overtimeTier2PremiumPercent: 100,
  restDayPremiumPercent: 100,
  nightPremiumPercent: 20,
});

export class RuleParamsError extends Error {}

function intIn(value: unknown, name: string, min: number, max: number): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < min || value > max) throw new RuleParamsError(`${name} must be an integer between ${min} and ${max}`);
  return value;
}

/** Merges tenant overrides over CLT defaults and rejects anything outside a sane range. */
export function normalizeRuleParams(input: unknown): RuleParams {
  if (input !== undefined && input !== null && (typeof input !== 'object' || Array.isArray(input))) throw new RuleParamsError('Rule parameters must be an object');
  const raw = { ...BR_CLT_DEFAULTS, ...(input as Partial<RuleParams> | null ?? {}) } as Record<string, unknown>;
  const known = new Set(Object.keys(BR_CLT_DEFAULTS));
  for (const key of Object.keys(raw)) if (!known.has(key)) throw new RuleParamsError(`Unknown rule parameter ${key}`);
  if (!Array.isArray(raw.breakRules) || raw.breakRules.length > 5) throw new RuleParamsError('breakRules must be a list of at most 5 rules');
  const breakRules = (raw.breakRules as unknown[]).map((rule, index) => {
    if (!rule || typeof rule !== 'object') throw new RuleParamsError(`breakRules[${index}] must be an object`);
    const value = rule as Record<string, unknown>;
    return { overMinutes: intIn(value.overMinutes, `breakRules[${index}].overMinutes`, 0, 1440), minBreakMinutes: intIn(value.minBreakMinutes, `breakRules[${index}].minBreakMinutes`, 0, 240) };
  }).sort((a, b) => b.overMinutes - a.overMinutes);
  for (const key of ['extendNightAfterFullNight', 'preAssignedBreak', 'timeBankRestDayWork', 'timeBankDebitShortfall']) if (typeof raw[key] !== 'boolean') throw new RuleParamsError(`${key} must be true or false`);
  const overtimePremium = intIn(raw.overtimePremiumPercent, 'overtimePremiumPercent', 50, 300);
  const tier2Premium = intIn(raw.overtimeTier2PremiumPercent, 'overtimeTier2PremiumPercent', 50, 300);
  if (tier2Premium < overtimePremium) throw new RuleParamsError('overtimeTier2PremiumPercent must not be below overtimePremiumPercent');
  return {
    markToleranceMinutes: intIn(raw.markToleranceMinutes, 'markToleranceMinutes', 0, 30),
    dailyToleranceMinutes: intIn(raw.dailyToleranceMinutes, 'dailyToleranceMinutes', 0, 60),
    nightStartMinute: intIn(raw.nightStartMinute, 'nightStartMinute', 0, 1439),
    nightEndMinute: intIn(raw.nightEndMinute, 'nightEndMinute', 0, 1439),
    nightHourSeconds: intIn(raw.nightHourSeconds, 'nightHourSeconds', 1800, 3600),
    extendNightAfterFullNight: raw.extendNightAfterFullNight as boolean,
    minInterjornadaMinutes: intIn(raw.minInterjornadaMinutes, 'minInterjornadaMinutes', 0, 1440),
    breakRules,
    preAssignedBreak: raw.preAssignedBreak as boolean,
    maxDailyOvertimeMinutes: intIn(raw.maxDailyOvertimeMinutes, 'maxDailyOvertimeMinutes', 0, 720),
    weeklyLimitMinutes: intIn(raw.weeklyLimitMinutes, 'weeklyLimitMinutes', 60, 7 * 1440),
    maxConsecutiveWorkDays: intIn(raw.maxConsecutiveWorkDays, 'maxConsecutiveWorkDays', 1, 30),
    sundayRestEveryWeeks: intIn(raw.sundayRestEveryWeeks, 'sundayRestEveryWeeks', 1, 52),
    shiftWindowBeforeMinutes: intIn(raw.shiftWindowBeforeMinutes, 'shiftWindowBeforeMinutes', 0, 720),
    shiftWindowAfterMinutes: intIn(raw.shiftWindowAfterMinutes, 'shiftWindowAfterMinutes', 0, 960),
    continuationMaxMinutes: intIn(raw.continuationMaxMinutes, 'continuationMaxMinutes', 60, 1440),
    duplicateMarkSeconds: intIn(raw.duplicateMarkSeconds, 'duplicateMarkSeconds', 0, 600),
    timeBankCreditPercent: intIn(raw.timeBankCreditPercent, 'timeBankCreditPercent', 50, 300),
    timeBankRestDayWork: raw.timeBankRestDayWork as boolean,
    timeBankDebitShortfall: raw.timeBankDebitShortfall as boolean,
    timeBankMaxNegativeMinutes: intIn(raw.timeBankMaxNegativeMinutes, 'timeBankMaxNegativeMinutes', 0, 100 * 60),
    overtimePremiumPercent: overtimePremium,
    overtimeTier2AfterMinutes: intIn(raw.overtimeTier2AfterMinutes, 'overtimeTier2AfterMinutes', 0, 720),
    overtimeTier2PremiumPercent: tier2Premium,
    restDayPremiumPercent: intIn(raw.restDayPremiumPercent, 'restDayPremiumPercent', 50, 300),
    nightPremiumPercent: intIn(raw.nightPremiumPercent, 'nightPremiumPercent', 20, 200),
  };
}

// ---------- time helpers ----------
const minuteMs = 60_000;
const dayMs = 86_400_000;
const zoneFormatters = new Map<string, Intl.DateTimeFormat>();

function zoneFormatter(zone: string): Intl.DateTimeFormat {
  let formatter = zoneFormatters.get(zone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat('en-US', { timeZone: zone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' });
    zoneFormatters.set(zone, formatter);
  }
  return formatter;
}

/** Offset of `zone` from UTC at instant `at`, in minutes (America/Sao_Paulo → -180). */
export function zoneOffsetMinutes(at: Date, zone: string): number {
  const parts = Object.fromEntries(zoneFormatter(zone).formatToParts(at).map(part => [part.type, part.value]));
  const asUtc = Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day), Number(parts.hour), Number(parts.minute), Number(parts.second));
  return Math.round((asUtc - Math.floor(at.getTime() / 1000) * 1000) / minuteMs);
}

/** Local calendar date (YYYY-MM-DD) of an instant in `zone`. */
export function localDate(at: Date, zone: string): string {
  return new Date(at.getTime() + zoneOffsetMinutes(at, zone) * minuteMs).toISOString().slice(0, 10);
}

/** Instant of local `day` + `minuteOfDay` in `zone`; minuteOfDay may exceed 1440 to reach the next day. */
export function zonedInstant(day: string, minuteOfDay: number, zone: string): Date {
  const base = Date.parse(`${day}T00:00:00.000Z`) + minuteOfDay * minuteMs;
  const first = base - zoneOffsetMinutes(new Date(base), zone) * minuteMs;
  return new Date(base - zoneOffsetMinutes(new Date(first), zone) * minuteMs);
}

export function addDays(day: string, days: number): string {
  return new Date(Date.parse(`${day}T00:00:00.000Z`) + days * dayMs).toISOString().slice(0, 10);
}

/** 0 = Sunday … 6 = Saturday, for a YYYY-MM-DD calendar date. */
export function weekday(day: string): number {
  return new Date(`${day}T00:00:00.000Z`).getUTCDay();
}

export function parseClock(value: string): number {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(value);
  if (!match) throw new RuleParamsError('Clock time must be HH:mm');
  return Number(match[1]) * 60 + Number(match[2]);
}

const minutesBetween = (from: Date, to: Date): number => Math.round((to.getTime() - from.getTime()) / minuteMs);
const truncateToMinute = (at: Date): Date => new Date(Math.floor(at.getTime() / minuteMs) * minuteMs);

// ---------- plans and marks ----------
export interface ShiftTimes { startMinute: number; endMinute: number; breakMinutes: number }
export interface DayPlan { workDate: string; dayType: RosterKind | null; shift: ShiftTimes | null; onLeave?: boolean }
export interface Interval { start: Date; end: Date }

/** Scheduled start/end instants; an end at or before the start crosses midnight. */
export function scheduledInterval(plan: DayPlan, zone: string): Interval | null {
  if (plan.dayType !== 'WORK' || !plan.shift) return null;
  const end = plan.shift.endMinute <= plan.shift.startMinute ? plan.shift.endMinute + 1440 : plan.shift.endMinute;
  return { start: zonedInstant(plan.workDate, plan.shift.startMinute, zone), end: zonedInstant(plan.workDate, end, zone) };
}

/** Sorted, minute-truncated marks with near-duplicates (double taps) removed. */
export function cleanMarks(marks: Date[], rules: RuleParams): Date[] {
  const sorted = marks.map(truncateToMinute).sort((a, b) => a.getTime() - b.getTime());
  const result: Date[] = [];
  for (const mark of sorted) {
    const last = result[result.length - 1];
    if (last && mark.getTime() - last.getTime() <= rules.duplicateMarkSeconds * 1000) continue;
    result.push(mark);
  }
  return result;
}

/**
 * Assigns each mark to a work date ("day cut"). A mark inside a scheduled shift window goes to the shift whose
 * nearest boundary is closest; any other mark continues an open pair from the previous mark when the gap is short,
 * otherwise it belongs to its own local calendar date.
 */
export function assignMarksToDays(marks: Date[], plans: DayPlan[], zone: string, rules: RuleParams): Map<string, Date[]> {
  const windows = plans.flatMap(plan => {
    const interval = scheduledInterval(plan, zone);
    if (!interval) return [];
    return [{ day: plan.workDate, interval, from: interval.start.getTime() - rules.shiftWindowBeforeMinutes * minuteMs, to: interval.end.getTime() + rules.shiftWindowAfterMinutes * minuteMs }];
  });
  const result = new Map<string, Date[]>();
  let lastDay: string | null = null, lastAt = 0;
  for (const mark of [...marks].sort((a, b) => a.getTime() - b.getTime())) {
    const at = mark.getTime();
    const candidates = windows.filter(window => at >= window.from && at <= window.to);
    let day: string;
    if (candidates.length) {
      const distance = (window: typeof windows[number]) => Math.min(Math.abs(at - window.interval.start.getTime()), Math.abs(at - window.interval.end.getTime()));
      day = candidates.reduce((best, window) => distance(window) < distance(best) ? window : best).day;
    } else if (lastDay && (result.get(lastDay)?.length ?? 0) % 2 === 1 && at - lastAt <= rules.continuationMaxMinutes * minuteMs) {
      day = lastDay;
    } else {
      day = localDate(mark, zone);
    }
    const list = result.get(day) ?? [];
    list.push(mark);
    result.set(day, list);
    lastDay = day; lastAt = at;
  }
  return result;
}

function overlapMinutes(a: Interval, b: Interval): number {
  const start = Math.max(a.start.getTime(), b.start.getTime()), end = Math.min(a.end.getTime(), b.end.getTime());
  return end > start ? Math.round((end - start) / minuteMs) : 0;
}

/** Clock minutes worked in the legal night window (art. 73), including Súmula 60 II extension after a full night. */
export function nightMinutes(intervals: Interval[], zone: string, rules: RuleParams): number {
  let total = 0;
  for (const interval of intervals) {
    const firstDay = addDays(localDate(interval.start, zone), -1), lastDay = localDate(interval.end, zone);
    let counted = 0, extendedFrom: number | null = null;
    for (let day = firstDay; day <= lastDay; day = addDays(day, 1)) {
      const endMinute = rules.nightEndMinute <= rules.nightStartMinute ? rules.nightEndMinute + 1440 : rules.nightEndMinute;
      const night = { start: zonedInstant(day, rules.nightStartMinute, zone), end: zonedInstant(day, endMinute, zone) };
      counted += overlapMinutes(interval, night);
      if (rules.extendNightAfterFullNight && interval.start <= night.start && interval.end > night.end) extendedFrom = night.end.getTime();
    }
    if (extendedFrom !== null) {
      // Extension minutes after the window that are not already inside another night window.
      const extension = { start: new Date(extendedFrom), end: interval.end };
      const nextDayNight = { start: zonedInstant(localDate(extension.start, zone), rules.nightStartMinute, zone), end: extension.end };
      counted += minutesBetween(extension.start, extension.end) - overlapMinutes(extension, nextDayNight);
    }
    total += counted;
  }
  return total;
}

/** Night clock minutes converted to legal (reduced-hour) minutes: 52m30s of clock = 60 minutes. */
export function reducedNightMinutes(clockMinutes: number, rules: RuleParams): number {
  return Math.round(clockMinutes * 3600 / rules.nightHourSeconds);
}

export interface Violation { code: ViolationCode; minutes?: number }
export interface DayResult {
  workDate: string;
  status: DayStatus;
  scheduledMinutes: number;
  workedMinutes: number;
  breakMinutes: number;
  nightMinutes: number;
  nightReducedMinutes: number;
  lateMinutes: number;
  earlyLeaveMinutes: number;
  overtimeMinutes: number;
  absenceMinutes: number;
  restDayWorkMinutes: number;
  interjornadaDeficitMinutes: number;
  suppressedBreakMinutes: number;
  markCount: number;
  firstMarkAt: Date | null;
  lastMarkAt: Date | null;
  violations: Violation[];
}

function emptyResult(workDate: string, status: DayStatus, marks: Date[]): DayResult {
  return { workDate, status, scheduledMinutes: 0, workedMinutes: 0, breakMinutes: 0, nightMinutes: 0, nightReducedMinutes: 0, lateMinutes: 0, earlyLeaveMinutes: 0, overtimeMinutes: 0, absenceMinutes: 0, restDayWorkMinutes: 0, interjornadaDeficitMinutes: 0, suppressedBreakMinutes: 0, markCount: marks.length, firstMarkAt: marks[0] ?? null, lastMarkAt: marks[marks.length - 1] ?? null, violations: [] };
}

/** Legal minutes of a scheduled shift (night portion counted with the reduced hour), net of the break. */
export function scheduledMinutes(plan: DayPlan, zone: string, rules: RuleParams): number {
  const interval = scheduledInterval(plan, zone);
  if (!interval || !plan.shift) return 0;
  const clock = minutesBetween(interval.start, interval.end), night = nightMinutes([interval], zone, rules);
  return Math.max(0, clock - plan.shift.breakMinutes + reducedNightMinutes(night, rules) - night);
}

/**
 * Computes one employee-day from its marks. `previousLastMark` is the last mark of the previous worked day,
 * used for the 11-hour rest check between shifts.
 */
export function computeDay(plan: DayPlan, rawMarks: Date[], zone: string, rules: RuleParams, previousLastMark: Date | null = null): DayResult {
  const marks = cleanMarks(rawMarks, rules);
  const interval = scheduledInterval(plan, zone);
  const scheduled = scheduledMinutes(plan, zone, rules);
  if (plan.onLeave) return { ...emptyResult(plan.workDate, 'LEAVE', marks), scheduledMinutes: scheduled };
  if (!marks.length) {
    if (interval && scheduled > 0) return { ...emptyResult(plan.workDate, 'ABSENT', marks), scheduledMinutes: scheduled, absenceMinutes: scheduled };
    if (plan.dayType === 'HOLIDAY') return emptyResult(plan.workDate, 'HOLIDAY', marks);
    if (plan.dayType && plan.dayType !== 'WORK') return emptyResult(plan.workDate, 'REST', marks);
    return emptyResult(plan.workDate, 'UNSCHEDULED', marks);
  }
  if (marks.length % 2 === 1) {
    // Never guess a missing mark: the day stays pending until the employee or manager fixes it.
    return { ...emptyResult(plan.workDate, 'MISSING_MARK', marks), scheduledMinutes: scheduled, violations: [{ code: 'ODD_MARKS' }] };
  }
  const pairs: Interval[] = [];
  for (let index = 0; index < marks.length; index += 2) pairs.push({ start: marks[index], end: marks[index + 1] });
  let clockWorked = pairs.reduce((sum, pair) => sum + minutesBetween(pair.start, pair.end), 0);
  const gaps = pairs.slice(1).map((pair, index) => minutesBetween(pairs[index].end, pair.start));
  let breakTotal = gaps.reduce((sum, gap) => sum + gap, 0), longestBreak = gaps.length ? Math.max(...gaps) : 0;
  if (pairs.length === 1 && rules.preAssignedBreak && plan.shift && plan.shift.breakMinutes > 0 && interval) {
    // Art. 74 §2: the break may be pre-noted instead of marked.
    clockWorked = Math.max(0, clockWorked - plan.shift.breakMinutes);
    breakTotal = longestBreak = plan.shift.breakMinutes;
  }
  const night = nightMinutes(pairs, zone, rules), nightReduced = reducedNightMinutes(night, rules);
  const worked = clockWorked + nightReduced - night;
  const violations: Violation[] = [];
  const result: DayResult = { ...emptyResult(plan.workDate, 'NORMAL', marks), scheduledMinutes: scheduled, workedMinutes: worked, breakMinutes: breakTotal, nightMinutes: night, nightReducedMinutes: nightReduced, violations };

  const requiredBreak = rules.breakRules.find(rule => clockWorked > rule.overMinutes)?.minBreakMinutes ?? 0;
  if (requiredBreak > longestBreak) {
    result.suppressedBreakMinutes = requiredBreak - longestBreak;
    violations.push({ code: 'INTRAJORNADA', minutes: result.suppressedBreakMinutes });
  }
  if (previousLastMark) {
    const rest = minutesBetween(previousLastMark, marks[0]);
    if (rest >= 0 && rest < rules.minInterjornadaMinutes) {
      result.interjornadaDeficitMinutes = rules.minInterjornadaMinutes - rest;
      violations.push({ code: 'INTERJORNADA', minutes: result.interjornadaDeficitMinutes });
    }
  }
  if (!interval) {
    result.restDayWorkMinutes = worked;
    if (plan.dayType && plan.dayType !== 'WORK') violations.push({ code: 'WORK_ON_REST_DAY', minutes: worked });
  } else {
    // Art. 58 §1 + Súmula 366: variations up to 5 min per mark and 10 min per day are ignored; beyond that, all count.
    const first = marks[0], last = marks[marks.length - 1];
    const late = Math.max(0, minutesBetween(interval.start, first)), early = Math.max(0, minutesBetween(first, interval.start));
    const leftEarly = Math.max(0, minutesBetween(last, interval.end)), stayed = Math.max(0, minutesBetween(interval.end, last));
    const startVariation = late + early, endVariation = leftEarly + stayed;
    const tolerated = startVariation <= rules.markToleranceMinutes && endVariation <= rules.markToleranceMinutes && startVariation + endVariation <= rules.dailyToleranceMinutes;
    if (!tolerated) {
      result.lateMinutes = late;
      result.earlyLeaveMinutes = leftEarly;
      result.overtimeMinutes = early + stayed;
    }
    if (result.overtimeMinutes > rules.maxDailyOvertimeMinutes) violations.push({ code: 'EXCESS_OVERTIME', minutes: result.overtimeMinutes - rules.maxDailyOvertimeMinutes });
  }
  if (violations.length || result.lateMinutes || result.earlyLeaveMinutes) result.status = 'IRREGULAR';
  return result;
}

/** Cross-day checks: weekly paid rest (art. 67), Sunday rest rotation and weekly contract hours. Input sorted by date. */
export function weeklyViolations(days: Pick<DayResult, 'workDate' | 'workedMinutes'>[], rules: RuleParams): Map<string, Violation[]> {
  const result = new Map<string, Violation[]>();
  const add = (day: string, violation: Violation) => result.set(day, [...(result.get(day) ?? []), violation]);
  let streak = 0, previous: string | null = null, sundaysWorked = 0;
  const weekTotals = new Map<string, { last: string; minutes: number }>();
  for (const day of days) {
    if (previous && addDays(previous, 1) !== day.workDate) streak = 0;
    previous = day.workDate;
    const worked = day.workedMinutes > 0;
    streak = worked ? streak + 1 : 0;
    if (worked && streak > rules.maxConsecutiveWorkDays) add(day.workDate, { code: 'CONSECUTIVE_DAYS', minutes: streak });
    if (weekday(day.workDate) === 0) {
      sundaysWorked = worked ? sundaysWorked + 1 : 0;
      if (worked && sundaysWorked >= rules.sundayRestEveryWeeks) add(day.workDate, { code: 'NO_SUNDAY_REST', minutes: sundaysWorked });
    }
    const monday = addDays(day.workDate, -((weekday(day.workDate) + 6) % 7));
    const week = weekTotals.get(monday) ?? { last: day.workDate, minutes: 0 };
    week.last = day.workDate; week.minutes += day.workedMinutes;
    weekTotals.set(monday, week);
  }
  for (const week of weekTotals.values()) if (week.minutes > rules.weeklyLimitMinutes) add(week.last, { code: 'WEEKLY_OVER_CONTRACT', minutes: week.minutes - rules.weeklyLimitMinutes });
  return result;
}

export interface PeriodSummary {
  workedMinutes: number;
  overtimeMinutes: number;
  nightMinutes: number;
  nightReducedMinutes: number;
  restDayWorkMinutes: number;
  absenceMinutes: number;
  lateMinutes: number;
  earlyLeaveMinutes: number;
  interjornadaDeficitMinutes: number;
  suppressedBreakMinutes: number;
  absentDays: number;
  missingMarkDays: number;
  dsrLossWeeks: number;
}

/** Payroll hand-off totals. A week with an unjustified absence loses its paid weekly rest (Lei 605/49 art. 6). */
export function summarizePeriod(days: Pick<DayResult, 'workDate' | 'status' | 'workedMinutes' | 'overtimeMinutes' | 'nightMinutes' | 'nightReducedMinutes' | 'restDayWorkMinutes' | 'absenceMinutes' | 'lateMinutes' | 'earlyLeaveMinutes' | 'interjornadaDeficitMinutes' | 'suppressedBreakMinutes'>[]): PeriodSummary {
  const summary: PeriodSummary = { workedMinutes: 0, overtimeMinutes: 0, nightMinutes: 0, nightReducedMinutes: 0, restDayWorkMinutes: 0, absenceMinutes: 0, lateMinutes: 0, earlyLeaveMinutes: 0, interjornadaDeficitMinutes: 0, suppressedBreakMinutes: 0, absentDays: 0, missingMarkDays: 0, dsrLossWeeks: 0 };
  const lossWeeks = new Set<string>();
  for (const day of days) {
    for (const key of ['workedMinutes', 'overtimeMinutes', 'nightMinutes', 'nightReducedMinutes', 'restDayWorkMinutes', 'absenceMinutes', 'lateMinutes', 'earlyLeaveMinutes', 'interjornadaDeficitMinutes', 'suppressedBreakMinutes'] as const) summary[key] += day[key];
    if (day.status === 'ABSENT') { summary.absentDays++; lossWeeks.add(addDays(day.workDate, -((weekday(day.workDate) + 6) % 7))); }
    if (day.status === 'MISSING_MARK') summary.missingMarkDays++;
  }
  summary.dsrLossWeeks = lossWeeks.size;
  return summary;
}

// ---------- geofence ----------
/** Great-circle distance in metres (haversine). */
export function distanceMeters(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const rad = Math.PI / 180, earth = 6_371_008.8;
  const dLat = (lat2 - lat1) * rad, dLon = (lon2 - lon1) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(dLon / 2) ** 2;
  return Math.round(2 * earth * Math.asin(Math.min(1, Math.sqrt(h))));
}

export interface FenceSite { id: string; latitude: number; longitude: number; radiusMeters: number }
export interface FenceResult { siteId: string | null; distanceMeters: number | null; within: boolean | null }

/** Nearest site wins; GPS accuracy is credited up to 100 m so a weak fix at the gate is not rejected. */
export function evaluateFence(latitude: number | null, longitude: number | null, accuracyMeters: number | null, sites: FenceSite[]): FenceResult {
  if (latitude === null || longitude === null || !sites.length) return { siteId: null, distanceMeters: null, within: null };
  let best: FenceSite | null = null, bestDistance = Infinity;
  for (const site of sites) {
    const distance = distanceMeters(latitude, longitude, site.latitude, site.longitude);
    if (distance < bestDistance) { best = site; bestDistance = distance; }
  }
  const slack = Math.min(Math.max(accuracyMeters ?? 0, 0), 100);
  return { siteId: best!.id, distanceMeters: bestDistance, within: bestDistance <= best!.radiusMeters + slack };
}
