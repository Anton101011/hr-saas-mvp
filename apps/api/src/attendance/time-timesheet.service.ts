import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { ActorContext } from '../auth/auth.types';
import { EmployeeScopeService } from '../platform/employee-scope.service';
import { publicEmployee } from '../platform/list-query';
import { PrismaService } from '../prisma.service';
import { TimeClockService } from './time-clock.service';
import { notifyTimesheet } from './attendance-effects';
import { dayString } from './time-common';
import { summarizePeriod } from './time-engine';

type Day = ReturnType<TimeClockService['publicDay']>;
const CLOSED = ['CLOSED', 'EXPORTED'] as const;
const STATES = ['DISPUTED', 'STALE', 'PENDING', 'AGREED'];
const REMIND_EVERY_MS = 12 * 3_600_000;

/** Hash over exactly what the employee is shown, so an acknowledgement proves which figures were agreed. */
export function timesheetHash(periodCode: string, days: Day[]): string {
  const facts = days.map(day => [day.workDate, day.status, day.firstMarkAt, day.lastMarkAt, day.markCount, day.workedMinutes, day.overtimeMinutes, day.nightReducedMinutes, day.restDayWorkMinutes, day.absenceMinutes, day.lateMinutes, day.earlyLeaveMinutes]);
  return createHash('sha256').update(JSON.stringify([periodCode, facts])).digest('hex');
}

/**
 * Espelho de ponto: once a period is closed, each employee sees their days and totals and either agrees or disputes
 * with a reason. HR follows signatures and disputes per period. Reopening and recomputing a period changes the hash,
 * so earlier acknowledgements show as stale until the employee confirms again.
 */
@Injectable()
export class TimeTimesheetService {
  constructor(private readonly prisma: PrismaService, private readonly time: TimeClockService, private readonly scopes: EmployeeScopeService) {}

  async mine(actor: ActorContext) {
    if (!actor.employeeId) return { linked: false, items: [] };
    const periods = await this.prisma.attendancePeriod.findMany({ where: { tenantId: actor.tenantId, status: { in: [...CLOSED] } }, orderBy: { startDate: 'desc' }, take: 12 });
    const acks = new Map((await this.prisma.timesheetAck.findMany({ where: { tenantId: actor.tenantId, employeeId: actor.employeeId, periodId: { in: periods.map(period => period.id) } } })).map(ack => [ack.periodId, ack]));
    const items = [];
    for (const period of periods) {
      const days = await this.days(actor.tenantId, actor.employeeId, period);
      if (!days.length) continue;
      const hash = timesheetHash(period.code, days), ack = acks.get(period.id);
      items.push({ period: this.publicPeriod(period), summary: summarizePeriod(days), days, contentHash: hash, ack: ack ? { agreed: ack.agreed, comment: ack.comment, ackedAt: ack.ackedAt.toISOString(), stale: ack.contentHash !== hash } : null });
    }
    return { linked: true, items };
  }

  async acknowledge(actor: ActorContext, periodId: string, input: { agreed: boolean; comment?: string; contentHash: string }, userAgent: string | undefined) {
    if (!actor.employeeId) throw new ForbiddenException('The account is not linked to an employee');
    const comment = input.comment?.trim() || null;
    if (!input.agreed && (!comment || comment.length < 5)) throw new BadRequestException('Explain what is wrong (at least 5 characters)');
    const period = await this.prisma.attendancePeriod.findFirst({ where: { tenantId: actor.tenantId, id: periodId } });
    if (!period) throw new NotFoundException('Period not found');
    if (!(CLOSED as readonly string[]).includes(period.status)) throw new ConflictException('Only closed periods can be acknowledged');
    const days = await this.days(actor.tenantId, actor.employeeId, period);
    if (!days.length) throw new NotFoundException('No timesheet for this period');
    // The client sends the hash it displayed: a period reopened in between is refused instead of signed blind.
    const hash = timesheetHash(period.code, days);
    if (hash !== input.contentHash) throw new ConflictException('The timesheet changed; reload it before confirming');
    const data = { agreed: input.agreed, comment, contentHash: hash, userAgent: userAgent?.slice(0, 300) ?? null, ackedAt: new Date() };
    await this.prisma.$transaction(async tx => {
      await tx.timesheetAck.upsert({ where: { tenantId_periodId_employeeId: { tenantId: actor.tenantId, periodId, employeeId: actor.employeeId! } }, create: { tenantId: actor.tenantId, periodId, employeeId: actor.employeeId!, ...data }, update: data });
      await tx.auditLog.create({ data: { tenantId: actor.tenantId, actorUserId: actor.userId, action: input.agreed ? 'time.timesheet.agree' : 'time.timesheet.dispute', resourceType: 'attendance_period', resourceId: periodId, summary: JSON.stringify({ employeeId: actor.employeeId, hash, comment }) } });
    });
    return { agreed: data.agreed, comment, ackedAt: data.ackedAt.toISOString(), stale: false };
  }

  /** HR follow-up of one period: who agreed, who disputed (with the reason) and who has not answered yet. */
  async status(actor: ActorContext, periodId: string, state?: string, limit = true) {
    if (state && !STATES.includes(state)) throw new BadRequestException('Unknown state');
    const period = await this.prisma.attendancePeriod.findFirst({ where: { tenantId: actor.tenantId, id: periodId } });
    if (!period) throw new NotFoundException('Period not found');
    const scope = await this.scopes.where(actor, 'attendance.read');
    const rows = await this.prisma.attendanceDay.findMany({ where: { tenantId: actor.tenantId, workDate: { gte: period.startDate, lte: period.endDate }, employee: scope }, orderBy: [{ employeeId: 'asc' }, { workDate: 'asc' }] });
    const byEmployee = new Map<string, Day[]>();
    for (const row of rows) byEmployee.set(row.employeeId, [...(byEmployee.get(row.employeeId) ?? []), this.time.publicDay(row)]);
    const ids = [...byEmployee.keys()];
    const [acks, employees] = await Promise.all([
      this.prisma.timesheetAck.findMany({ where: { tenantId: actor.tenantId, periodId, employeeId: { in: ids } } }),
      this.prisma.employee.findMany({ where: { tenantId: actor.tenantId, id: { in: ids } }, select: { id: true, employeeNo: true, fullName: true } }),
    ]);
    const ackOf = new Map(acks.map(ack => [ack.employeeId, ack])), names = new Map(employees.map(row => [row.id, publicEmployee(row)]));
    const counts = { employees: ids.length, agreed: 0, disputed: 0, stale: 0, pending: 0 };
    const items = ids.map(employeeId => {
      const ack = ackOf.get(employeeId), stale = !!ack && ack.contentHash !== timesheetHash(period.code, byEmployee.get(employeeId)!);
      const state = !ack ? 'PENDING' : stale ? 'STALE' : ack.agreed ? 'AGREED' : 'DISPUTED';
      counts[state === 'PENDING' ? 'pending' : state === 'STALE' ? 'stale' : state === 'AGREED' ? 'agreed' : 'disputed']++;
      return { employee: names.get(employeeId) ?? { id: employeeId, employeeNo: '', fullName: '' }, state, comment: ack?.comment ?? null, ackedAt: ack?.ackedAt.toISOString() ?? null };
    });
    const order: Record<string, number> = { DISPUTED: 0, STALE: 1, PENDING: 2, AGREED: 3 };
    items.sort((a, b) => order[a.state] - order[b.state] || a.employee.employeeNo.localeCompare(b.employee.employeeNo));
    // Counts cover everyone; the list (disputes first) can be narrowed to one state, at most 1000 rows.
    return { period: this.publicPeriod(period), counts, items: (state ? items.filter(item => item.state === state) : items).slice(0, limit ? 1000 : undefined) };
  }

  /** Reminds everyone in scope who has not confirmed yet (pending or stale); disputes wait for HR, not the employee. */
  async remind(actor: ActorContext, periodId: string) {
    const { period, items } = await this.status(actor, periodId, undefined, false);
    if (!(CLOSED as readonly string[]).includes(period.status)) throw new ConflictException('Only closed periods can be confirmed');
    const ids = items.filter(item => item.state === 'PENDING' || item.state === 'STALE').map(item => item.employee.id);
    if (!ids.length) return { notified: 0 };
    const notified = await this.prisma.$transaction(async tx => {
      // One reminder per period every 12 hours, so repeated clicks do not flood thousands of phones.
      const recent = await tx.auditLog.findFirst({ where: { tenantId: actor.tenantId, action: 'time.timesheet.remind', resourceId: periodId, createdAt: { gte: new Date(Date.now() - REMIND_EVERY_MS) } }, select: { createdAt: true } });
      if (recent) throw new ConflictException(`A reminder was already sent at ${recent.createdAt.toISOString()}; wait 12 hours`);
      const count = await notifyTimesheet(tx, actor.tenantId, { id: periodId, startDate: new Date(`${period.startDate}T00:00:00.000Z`), endDate: new Date(`${period.endDate}T00:00:00.000Z`) }, ids);
      await tx.auditLog.create({ data: { tenantId: actor.tenantId, actorUserId: actor.userId, action: 'time.timesheet.remind', resourceType: 'attendance_period', resourceId: periodId, summary: JSON.stringify({ employees: ids.length, notified: count }) } });
      return count;
    }, { timeout: 60_000 });
    return { notified };
  }

  private async days(tenantId: string, employeeId: string, period: { startDate: Date; endDate: Date }): Promise<Day[]> {
    const rows = await this.prisma.attendanceDay.findMany({ where: { tenantId, employeeId, workDate: { gte: period.startDate, lte: period.endDate } }, orderBy: { workDate: 'asc' } });
    return rows.map(row => this.time.publicDay(row));
  }

  private publicPeriod(period: { id: string; code: string; startDate: Date; endDate: Date; status: string }) {
    return { id: period.id, code: period.code, startDate: dayString(period.startDate), endDate: dayString(period.endDate), status: period.status };
  }
}
