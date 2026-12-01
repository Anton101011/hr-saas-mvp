import { BadRequestException, ConflictException } from '@nestjs/common';

type PolicyRow = {
  id: string;
  scopeType: 'TENANT' | 'ORG_UNIT' | 'POSITION';
  scopeId: string | null;
  status: string;
  effectiveFrom: string;
  effectiveTo: string | null;
};

function parseDate(value: string, name: string): Date {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new BadRequestException(`${name} must be a valid YYYY-MM-DD date`);
  const date = new Date(`${value}T00:00:00.000Z`);
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== value) throw new BadRequestException(`${name} must be a valid YYYY-MM-DD date`);
  return date;
}

export function resolveLeavePolicy<T extends PolicyRow>(rows: T[], context: { orgUnitId: string | null; positionId: string | null; date: string }): T {
  parseDate(context.date, 'date');
  const applicable = rows.filter(row => {
    if (row.status !== 'PUBLISHED' || row.effectiveFrom > context.date || (row.effectiveTo && row.effectiveTo < context.date)) return false;
    if (row.scopeType === 'TENANT') return row.scopeId === null;
    if (row.scopeType === 'ORG_UNIT') return !!context.orgUnitId && row.scopeId === context.orgUnitId;
    if (row.scopeType === 'POSITION') return !!context.positionId && row.scopeId === context.positionId;
    return false;
  });
  const priority = (row: PolicyRow) => row.scopeType === 'POSITION' ? 3 : row.scopeType === 'ORG_UNIT' ? 2 : 1;
  const highest = Math.max(0, ...applicable.map(priority));
  const winners = applicable.filter(row => priority(row) === highest);
  if (!winners.length) throw new BadRequestException('No published leave policy applies to this employee and date');
  if (winners.length > 1) throw new ConflictException('More than one published leave policy applies at the same scope and date');
  return winners[0];
}

export function countWorkingDays(from: string, to: string, calendar: { workWeekDays: number[]; holidays: string[] }): number {
  const start = parseDate(from, 'from'), end = parseDate(to, 'to');
  if (end < start) throw new BadRequestException('Leave end date must be on or after its start date');
  const weekdays = new Set(calendar.workWeekDays);
  if (!weekdays.size || [...weekdays].some(day => !Number.isInteger(day) || day < 0 || day > 6)) throw new BadRequestException('Calendar work days must contain valid weekdays');
  const holidays = new Set(calendar.holidays);
  for (const holiday of holidays) parseDate(holiday, 'holiday');
  let count = 0;
  for (let day = start.getTime(); day <= end.getTime(); day += 86_400_000) {
    const date = new Date(day).toISOString().slice(0, 10);
    if (weekdays.has(new Date(day).getUTCDay()) && !holidays.has(date)) count++;
  }
  return count;
}

export function countLeaveUnits(from: string, to: string, policy: {
  unit: 'WORKDAY' | 'HALF_DAY' | 'HOUR';
  workWeekDays: number[]; holidays: string[]; dayStart: string; dayEnd: string;
  breakStart: string | null; breakEnd: string | null;
}): number {
  const days = countWorkingDays(from, to, policy);
  if (policy.unit === 'WORKDAY') return days;
  const toMinutes = (value: string) => {
    const match = /^(\d{2}):(\d{2})$/.exec(value);
    if (!match || Number(match[1]) > 23 || Number(match[2]) > 59) throw new BadRequestException('Calendar contains an invalid work time');
    return Number(match[1]) * 60 + Number(match[2]);
  };
  const start = toMinutes(policy.dayStart), end = toMinutes(policy.dayEnd);
  const breakMinutes = policy.breakStart && policy.breakEnd ? toMinutes(policy.breakEnd) - toMinutes(policy.breakStart) : 0;
  const workMinutes = end - start - breakMinutes;
  if (workMinutes <= 0) throw new BadRequestException('Calendar has no working time');
  return policy.unit === 'HALF_DAY' ? days * 2 : days * workMinutes / 60;
}

function localInstant(day: string, clock: string, timeZone: string): Date {
  const [year, month, date] = day.split('-').map(Number), [hour, minute] = clock.split(':').map(Number);
  const target = Date.UTC(year, month - 1, date, hour, minute);
  let instant = target;
  const formatter = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  for (let i = 0; i < 3; i++) {
    const parts = Object.fromEntries(formatter.formatToParts(new Date(instant)).map(part => [part.type, part.value]));
    const represented = Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day), Number(parts.hour), Number(parts.minute));
    instant += target - represented;
  }
  return new Date(instant);
}

export function countRequestedLeaveUnits(startAt: Date, endAt: Date, from: string, to: string, timeZone: string, policy: {
  unit: 'WORKDAY' | 'HALF_DAY' | 'HOUR'; workWeekDays: number[]; holidays: string[];
  dayStart: string; dayEnd: string; breakStart: string | null; breakEnd: string | null;
}): number {
  const days = countWorkingDays(from, to, policy), weekdaysSet = new Set(policy.workWeekDays), holidaysSet = new Set(policy.holidays);
  if (!days) return 0;
  const start = new Date(`${from}T00:00:00.000Z`).getTime(), end = new Date(`${to}T00:00:00.000Z`).getTime();
  let minutes = 0;
  const intervals: [string, string][] = policy.breakStart && policy.breakEnd ? [[policy.dayStart, policy.breakStart], [policy.breakEnd, policy.dayEnd]] : [[policy.dayStart, policy.dayEnd]];
  const clockMinutes = (value: string) => { const [hour, minute] = value.split(':').map(Number); return hour * 60 + minute; };
  const dayWorkMinutes = intervals.reduce((sum, [fromTime, toTime]) => sum + clockMinutes(toTime) - clockMinutes(fromTime), 0);
  if (dayWorkMinutes <= 0) throw new BadRequestException('Calendar has no working time');
  for (let current = start; current <= end; current += 86_400_000) {
    const day = new Date(current).toISOString().slice(0, 10);
    if (!weekdaysSet.has(new Date(current).getUTCDay()) || holidaysSet.has(day)) continue;
    for (const [fromTime, toTime] of intervals) {
      const left = Math.max(startAt.getTime(), localInstant(day, fromTime, timeZone).getTime());
      const right = Math.min(endAt.getTime(), localInstant(day, toTime, timeZone).getTime());
      if (right > left) minutes += (right - left) / 60_000;
    }
  }
  const hours = minutes / 60, units = policy.unit === 'HOUR' ? hours : policy.unit === 'WORKDAY' ? hours / (dayWorkMinutes / 60) : hours / (dayWorkMinutes / 120);
  return Math.round(units * 10_000) / 10_000;
}
