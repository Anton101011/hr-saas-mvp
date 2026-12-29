import { BadRequestException, HttpException, Injectable } from '@nestjs/common';
import { Prisma } from '@northstar/database';
import { ActorContext } from '../auth/auth.types';
import { EmployeeScopeService } from '../platform/employee-scope.service';
import { pagination, publicEmployee } from '../platform/list-query';
import { PrismaService } from '../prisma.service';
import { TimeClockService } from './time-clock.service';
import { dateOnly, dayString, range } from './time-common';
import { Interval, localDate, parseClock, scheduledInterval, zonedInstant } from './time-engine';
import { DateRangeQuery, ExceptionResolveInput } from './time-clock.dto';

export const EXCEPTION_STATUSES = ['MISSING_MARK', 'ABSENT', 'IRREGULAR'] as const;
type ExceptionStatus = typeof EXCEPTION_STATUSES[number];

/**
 * The likely missing mark of an odd day: the scheduled start or end, whichever lies farther from every recorded
 * mark (a lone morning mark lacks the exit, a lone evening one the entry). Never in the future; null without a shift.
 */
export function suggestMark(interval: Interval | null, marks: Date[], now: Date): Date | null {
  if (!interval || marks.length % 2 === 0) return null;
  const gap = (at: Date): number => Math.min(...marks.map(mark => Math.abs(mark.getTime() - at.getTime())));
  const pick = gap(interval.start) >= gap(interval.end) ? interval.start : interval.end;
  return pick.getTime() <= now.getTime() ? pick : null;
}

/**
 * Manager inbox of "inconsistências": days in scope with a missing mark, an absence or a legal violation, each with
 * its marks and a suggested fix, so a team is cleared in one screen before the period closes.
 */
@Injectable()
export class TimeExceptionsService {
  constructor(private readonly prisma: PrismaService, private readonly time: TimeClockService, private readonly scopes: EmployeeScopeService) {}

  async inbox(actor: ActorContext, query: DateRangeQuery) {
    if (query.status && !(EXCEPTION_STATUSES as readonly string[]).includes(query.status)) throw new BadRequestException('Unknown status');
    const tenantZone = await this.time.tenantZone(this.prisma, actor.tenantId), window = range(query.from, query.to, tenantZone, 62);
    const { page, pageSize, skip } = pagination({ page: query.page, pageSize: query.pageSize ?? '50' });
    const scope = await this.scopes.where(actor, 'attendance.read');
    const base: Prisma.AttendanceDayWhereInput = { tenantId: actor.tenantId, workDate: { gte: dateOnly(window.from), lte: dateOnly(window.to) }, employee: { AND: [scope, ...(query.employeeId ? [{ id: query.employeeId }] : [])] } };
    const where: Prisma.AttendanceDayWhereInput = { ...base, status: query.status ? query.status as ExceptionStatus : { in: [...EXCEPTION_STATUSES] } };
    const [rows, total, groups] = await Promise.all([
      // Missing marks first (they block closing), then absences, then violations (enum declaration order, descending); oldest first within each.
      this.prisma.attendanceDay.findMany({ where, include: { employee: { select: { id: true, employeeNo: true, fullName: true, timeProfile: { select: { site: { select: { timeZone: true } }, timeClock: { select: { timeZone: true } } } } } } }, orderBy: [{ status: 'desc' },{ workDate: 'asc' }, { employeeId: 'asc' }], skip, take: pageSize }),
      this.prisma.attendanceDay.count({ where }),
      this.prisma.attendanceDay.groupBy({ by: ['status'], where: { ...base, status: { in: [...EXCEPTION_STATUSES] } }, _count: { _all: true } }),
    ]);
    const ids = [...new Set(rows.map(row => row.employeeId))];
    const spans = rows.filter(row => row.firstMarkAt && row.lastMarkAt);
    const [marks, shifts] = await Promise.all([
      spans.length ? this.prisma.timeMark.findMany({ where: { tenantId: actor.tenantId, employeeId: { in: ids }, status: 'VALID', OR: spans.map(row => ({ employeeId: row.employeeId, markedAt: { gte: new Date(row.firstMarkAt!.getTime() - 60_000), lte: new Date(row.lastMarkAt!.getTime() + 60_000) } })) }, select: { id: true, employeeId: true, markedAt: true, source: true, nsr: true }, orderBy: { markedAt: 'asc' } }) : Promise.resolve<{ id: string; employeeId: string | null; markedAt: Date; source: string; nsr: number | null }[]>([]),
      this.prisma.shiftDefinition.findMany({ where: { tenantId: actor.tenantId, id: { in: [...new Set(rows.map(row => row.shiftId).filter((id): id is string => !!id))] } }, select: { id: true, startTime: true, endTime: true, breakMinutes: true } }),
    ]);
    const shiftById = new Map(shifts.map(shift => [shift.id, shift])), now = new Date();
    const items = rows.map(row => {
      const zone = row.employee.timeProfile?.site?.timeZone ?? row.employee.timeProfile?.timeClock?.timeZone ?? tenantZone;
      const own = row.firstMarkAt && row.lastMarkAt ? marks.filter(mark => mark.employeeId === row.employeeId && mark.markedAt.getTime() >= row.firstMarkAt!.getTime() - 60_000 && mark.markedAt.getTime() <= row.lastMarkAt!.getTime() + 60_000) : [];
      const shift = row.shiftId ? shiftById.get(row.shiftId) : undefined;
      const interval = shift ? scheduledInterval({ workDate: dayString(row.workDate), dayType: row.dayType, shift: { startMinute: parseClock(shift.startTime), endMinute: parseClock(shift.endTime), breakMinutes: shift.breakMinutes } }, zone) : null;
      const suggestion = row.status === 'MISSING_MARK' ? suggestMark(interval, own.map(mark => mark.markedAt), now) : null;
      return {
        ...this.time.publicDay(row), employee: publicEmployee(row.employee), timeZone: zone,
        shift: shift ? { startTime: shift.startTime, endTime: shift.endTime } : null,
        marks: own.map(mark => ({ id: mark.id, markedAt: mark.markedAt.toISOString(), source: mark.source, nsr: mark.nsr })),
        suggestedMarkAt: suggestion?.toISOString() ?? null,
      };
    });
    const counts = Object.fromEntries(EXCEPTION_STATUSES.map(status => [status, groups.find(group => group.status === status)?._count._all ?? 0])) as Record<ExceptionStatus, number>;
    return { from: window.from, to: window.to, items, page, pageSize, total, counts };
  }

  /**
   * Live presence per org unit ("quem está no posto"): marks since local midnight decide in (odd count), out (even) or
   * not arrived; an approved leave covering now counts as on leave. With `orgUnitId`, also lists the people of that unit.
   */
  async presence(actor: ActorContext, orgUnitId?: string) {
    const zone = await this.time.tenantZone(this.prisma, actor.tenantId), now = new Date(), today = localDate(now, zone);
    const scope = await this.scopes.where(actor, 'attendance.read');
    const [employees, marks, leaves] = await Promise.all([
      this.prisma.employee.findMany({ where: { AND: [scope, { tenantId: actor.tenantId, status: { in: ['ACTIVE', 'PENDING_EXIT'] } }] }, select: { id: true, employeeNo: true, fullName: true, orgUnitId: true } }),
      this.prisma.timeMark.groupBy({ by: ['employeeId'], where: { tenantId: actor.tenantId, status: 'VALID', employeeId: { not: null }, markedAt: { gte: zonedInstant(today, 0, zone), lte: now } }, _count: { _all: true }, _max: { markedAt: true } }),
      this.prisma.leaveRequest.findMany({ where: { tenantId: actor.tenantId, status: 'APPROVED', startAt: { lte: now }, endAt: { gt: now } }, select: { employeeId: true } }),
    ]);
    const markOf = new Map(marks.map(row => [row.employeeId!, row])), away = new Set(leaves.map(row => row.employeeId));
    type State = 'PRESENT' | 'LEFT' | 'ON_LEAVE' | 'NOT_ARRIVED';
    const stateOf = (id: string): State => { const count = markOf.get(id)?._count._all ?? 0; return count % 2 ? 'PRESENT' : count ? 'LEFT' : away.has(id) ? 'ON_LEAVE' : 'NOT_ARRIVED'; };
    const blank = () => ({ headcount: 0, PRESENT: 0, LEFT: 0, ON_LEAVE: 0, NOT_ARRIVED: 0 });
    const byUnit = new Map<string, ReturnType<typeof blank>>(), totals = blank();
    for (const employee of employees) {
      const state = stateOf(employee.id), unit = byUnit.get(employee.orgUnitId) ?? blank();
      unit.headcount++; unit[state]++; totals.headcount++; totals[state]++; byUnit.set(employee.orgUnitId, unit);
    }
    const units = await this.prisma.orgUnit.findMany({ where: { tenantId: actor.tenantId, id: { in: [...byUnit.keys()] } }, select: { id: true, code: true, name: true } });
    const unitOf = new Map(units.map(unit => [unit.id, unit]));
    const order: Record<State, number> = { NOT_ARRIVED: 0, PRESENT: 1, LEFT: 2, ON_LEAVE: 3 };
    return {
      date: today, at: now.toISOString(), timeZone: zone, totals,
      units: [...byUnit.entries()].map(([id, counts]) => ({ orgUnit: unitOf.get(id) ?? { id, code: '', name: '' }, ...counts })).sort((a, b) => b.NOT_ARRIVED - a.NOT_ARRIVED || a.orgUnit.code.localeCompare(b.orgUnit.code)),
      people: orgUnitId ? employees.filter(employee => employee.orgUnitId === orgUnitId).map(employee => ({ employee: publicEmployee(employee), state: stateOf(employee.id), lastMarkAt: markOf.get(employee.id)?._max.markedAt?.toISOString() ?? null })).sort((a, b) => order[a.state] - order[b.state] || a.employee.employeeNo.localeCompare(b.employee.employeeNo)) : [],
    };
  }
  /** Includes each missing mark with the same reason; one failure (scope, closed period, duplicate) does not stop the rest. */
  async resolve(actor: ActorContext, input: ExceptionResolveInput) {
    const reason = input.reason.trim(), results: { employeeId: string; markedAt: string; ok: boolean; error?: string }[] = [];
    for (const item of input.items) {
      try { await this.time.adjustMark(actor, { employeeId: item.employeeId, markedAt: item.markedAt, reason }); results.push({ ...item, ok: true }); }
      catch (error) { if (!(error instanceof HttpException)) throw error; results.push({ ...item, ok: false, error: error.message }); }
    }
    return { applied: results.filter(row => row.ok).length, failed: results.filter(row => !row.ok).length, results };
  }
}
