import { BadRequestException } from '@nestjs/common';

const dayMs = 86400000;
const formatters = new Map<string, Intl.DateTimeFormat>();
export function validateBusinessTimeZone(input: string): string {
  try {
    if (typeof input !== 'string' || !input.trim() || /^[+-]/.test(input)) throw new Error();
    return new Intl.DateTimeFormat('en-US', { timeZone: input }).resolvedOptions().timeZone;
  } catch { throw new BadRequestException('A valid IANA business time zone is required'); }
}
export function businessDate(at: Date, zone: string): string {
  if (!Number.isFinite(at.getTime())) throw new BadRequestException('Invalid timestamp');
  let formatter = formatters.get(zone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat('en-US', { timeZone: validateBusinessTimeZone(zone), year: 'numeric', month: '2-digit', day: '2-digit' });
    formatters.set(zone, formatter);
  }
  const parts = formatter.formatToParts(at);
  return ['year', 'month', 'day'].map(type => parts.find(part => part.type === type)!.value.padStart(type === 'year' ? 4 : 2, '0')).join('-');
}
function calendarDate(value: string): Date {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new BadRequestException('Date must be YYYY-MM-DD');
  const at = new Date(`${value}T00:00:00.000Z`);
  if (!Number.isFinite(at.getTime()) || at.toISOString().slice(0, 10) !== value) throw new BadRequestException('Invalid calendar date');
  return at;
}
function firstInstant(day: string, zone: string): Date {
  const center = calendarDate(day).getTime();
  let low = center - 2 * dayMs, high = center + 2 * dayMs;
  while (low < high) {
    const middle = Math.floor((low + high) / 2);
    if (businessDate(new Date(middle), zone) < day) low = middle + 1;
    else high = middle;
  }
  const at = new Date(low);
  if (businessDate(at, zone) !== day) throw new BadRequestException('Calendar date does not exist in the business time zone');
  return at;
}
export function dateRange(from: string | undefined, to: string | undefined, zone: string, now = new Date()): { from: Date; to: Date } {
  const endDay = to ?? businessDate(now, zone);
  const end = calendarDate(endDay);
  const startDay = from ?? new Date(end.getTime() - 29 * dayMs).toISOString().slice(0, 10);
  const start = calendarDate(startDay);
  const count = (end.getTime() - start.getTime()) / dayMs + 1;
  if (count < 1 || count > 366) throw new BadRequestException('Date range must contain 1 to 366 company dates');
  return { from: firstInstant(startDay, zone), to: firstInstant(new Date(end.getTime() + dayMs).toISOString().slice(0, 10), zone) };
}
export function parseTimestamp(input: string): Date {
  if (typeof input !== 'string' || !/^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,3})?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/.test(input)) throw new BadRequestException('Timestamp must be ISO 8601 with an explicit timezone');
  calendarDate(input.slice(0, 10));
  const at = new Date(input);
  if (!Number.isFinite(at.getTime())) throw new BadRequestException('Invalid timestamp');
  return at;
}
export function validateRequestedCorrection(workDate: string, requestedAt: Date, zone: string, now = new Date()): void {
  calendarDate(workDate);
  if (requestedAt > now || workDate > businessDate(now, zone) || businessDate(requestedAt, zone) !== workDate) throw new BadRequestException('Correction must match its company date and cannot be in the future');
}
