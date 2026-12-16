import { BadRequestException } from '@nestjs/common';
import { addDays, localDate } from './time-engine';

export const dayMs = 86_400_000;
export const dateOnly = (value: string): Date => new Date(`${value}T00:00:00.000Z`);
export const dayString = (value: Date): string => value.toISOString().slice(0, 10);

export function validDay(value: string, name: string): string {
  const at = dateOnly(value);
  if (!Number.isFinite(at.getTime()) || dayString(at) !== value) throw new BadRequestException(`${name} is not a valid date`);
  return value;
}

/** A closed date window; defaults to the last 31 days in `zone`. */
export function range(from: string | undefined, to: string | undefined, zone: string, maxDays: number): { from: string; to: string; days: string[] } {
  const end = validDay(to ?? localDate(new Date(), zone), 'to');
  const start = validDay(from ?? addDays(end, -30), 'from');
  const count = (dateOnly(end).getTime() - dateOnly(start).getTime()) / dayMs + 1;
  if (count < 1 || count > maxDays) throw new BadRequestException(`Date range must contain 1 to ${maxDays} days`);
  return { from: start, to: end, days: Array.from({ length: count }, (_, index) => addDays(start, index)) };
}
