import { BadRequestException, Injectable, NotFoundException, UnprocessableEntityException } from '@nestjs/common';
import { ActorContext } from '../auth/auth.types';
import { EmployeeScopeService } from '../platform/employee-scope.service';
import { PrismaService } from '../prisma.service';
import { AejAbsence, AejLink, AejMark, AejSchedule, buildAej, labelDayMarks } from './aej';
import { normalizeDocument } from './br-documents';
import { AejQuery } from './time-clock.dto';
import { employerDocument } from './time-clock.service';
import { dateOnly, dayMs, dayString, validDay } from './time-common';
import { addDays, localDate, normalizeRuleParams, parseClock, scheduledMinutes, zonedInstant } from './time-engine';

const MAX_AEJ_DAYS = 92;
const NO_SCHEDULE = 'SEM-HORARIO';

/** Program (PTRP) and developer identification for record 08, set per deployment. */
export function aejProgram(env: NodeJS.ProcessEnv = process.env) {
  return {
    name: env.PTRP_NAME?.trim() || 'Northstar HR',
    version: env.PTRP_VERSION?.trim() || '1.0',
    developerDocument: normalizeDocument(env.PTRP_DEVELOPER_DOCUMENT ?? ''),
    developerName: env.PTRP_DEVELOPER_NAME?.trim() ?? '',
    developerEmail: env.PTRP_DEVELOPER_EMAIL?.trim() ?? '',
  };
}

/** "HH:mm" plus minutes, wrapping past midnight. */
const shiftClock = (clock: string, minutes: number): string => {
  const total = (parseClock(clock) + minutes + 1440) % 1440;
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
};

@Injectable()
export class TimeAejService {
  constructor(private readonly prisma: PrismaService, private readonly scopes: EmployeeScopeService) {}

  /**
   * Builds the AEJ for one employer establishment (CNPJ/CPF) over a date range. Marks come from every clock with that
   * document; days already computed decide which work day a mark belongs to and its contractual schedule.
   */
  async aej(actor: ActorContext, query: AejQuery, audited = true): Promise<{ filename: string; content: string; warnings: string[] }> {
    validDay(query.from, 'from'); validDay(query.to, 'to');
    if (query.to < query.from) throw new BadRequestException('to must not precede from');
    if ((dateOnly(query.to).getTime() - dateOnly(query.from).getTime()) / dayMs >= MAX_AEJ_DAYS) throw new BadRequestException(`An AEJ covers at most ${MAX_AEJ_DAYS} days; export longer ranges in parts`);
    const document = employerDocument(query.employerDocument)!;
    const tenantId = actor.tenantId;
    const clocks = await this.prisma.timeClock.findMany({ where: { tenantId, employerDocument: document }, orderBy: { code: 'asc' }, select: { id: true, code: true, kind: true, serialNumber: true, employerName: true, inpiRegistration: true, timeZone: true } });
    if (!clocks.length) throw new NotFoundException('No time clock uses this employer CNPJ/CPF');
    const zone = clocks[0].timeZone, clockIds = clocks.map(clock => clock.id);
    const start = zonedInstant(addDays(query.from, -1), 0, zone), end = zonedInstant(addDays(query.to, 2), 0, zone);
    const scope = await this.scopes.where(actor, 'attendance.export');
    const marks = await this.prisma.timeMark.findMany({ where: { tenantId, timeClockId: { in: clockIds }, employeeId: { not: null }, markedAt: { gte: start, lt: end }, employee: scope }, select: { employeeId: true, timeClockId: true, markedAt: true, timeZone: true, source: true, status: true, reason: true, disregardReason: true }, orderBy: [{ markedAt: 'asc' }, { nsr: 'asc' }] });
    const assigned = await this.prisma.employeeTimeProfile.findMany({ where: { tenantId, timeClockId: { in: clockIds }, employee: { AND: [scope, { status: { in: ['ACTIVE', 'PENDING_EXIT'] } }] } }, select: { employeeId: true } });
    const employeeIds = [...new Set([...assigned.map(row => row.employeeId), ...marks.map(row => row.employeeId!)])];
    const [employees, profiles, days, bank, shifts, ruleSets] = await Promise.all([
      this.prisma.employee.findMany({ where: { tenantId, id: { in: employeeIds } }, select: { id: true, employeeNo: true, fullName: true }, orderBy: [{ employeeNo: 'asc' }, { id: 'asc' }] }),
      this.prisma.employeeTimeProfile.findMany({ where: { tenantId, employeeId: { in: employeeIds } }, select: { employeeId: true, documentNumber: true, defaultShiftId: true, ruleSetCode: true } }),
      this.prisma.attendanceDay.findMany({ where: { tenantId, employeeId: { in: employeeIds }, workDate: { gte: dateOnly(query.from), lte: dateOnly(query.to) } }, select: { employeeId: true, workDate: true, dayType: true, status: true, shiftId: true, firstMarkAt: true, lastMarkAt: true } }),
      this.prisma.timeBankEntry.findMany({ where: { tenantId, employeeId: { in: employeeIds }, workDate: { gte: dateOnly(query.from), lte: dateOnly(query.to) }, kind: { in: ['CREDIT', 'DEBIT', 'ADJUST'] } }, select: { employeeId: true, workDate: true, minutes: true } }),
      this.prisma.shiftDefinition.findMany({ where: { tenantId }, select: { id: true, code: true, startTime: true, endTime: true, breakMinutes: true, breakStartTime: true } }),
      this.prisma.attendanceRuleSet.findMany({ where: { tenantId, effectiveFrom: { lte: dateOnly(query.to) } }, orderBy: { effectiveFrom: 'desc' }, select: { code: true, params: true } }),
    ]);
    const profileBy = new Map(profiles.map(row => [row.employeeId, row]));
    const warnings: string[] = [];
    // Marks of an employee without CPF cannot be reported; employees who only belong to the clock are left out.
    const marked = new Set(marks.map(mark => mark.employeeId!));
    const withoutCpf = employees.filter(employee => !profileBy.get(employee.id)?.documentNumber);
    const blocking = withoutCpf.filter(employee => marked.has(employee.id));
    if (blocking.length) throw new UnprocessableEntityException(`${blocking.length} employee(s) with marks have no CPF on their time profile (e.g. ${blocking.slice(0, 3).map(row => row.employeeNo).join(', ')})`);
    if (withoutCpf.length) warnings.push('EMPLOYEES_WITHOUT_CPF');
    const reported = employees.filter(employee => profileBy.get(employee.id)?.documentNumber);
    const links: AejLink[] = reported.map((employee, index) => ({ id: index + 1, cpf: profileBy.get(employee.id)!.documentNumber!, name: employee.fullName }));
    const linkBy = new Map(reported.map((employee, index) => [employee.id, index + 1]));
    // ISO 8859-1 cannot carry e.g. CJK names; they would print as "?" and need the registered (Latin) name instead.
    if (reported.some(employee => /[^\x20-\x7E\xA0-\xFF]/.test(employee.fullName))) warnings.push('NON_LATIN_NAMES');
    const repBy = new Map(clocks.map((clock, index) => [clock.id, index + 1]));
    if (clocks.some(clock => clock.kind === 'REP_P' && !clock.inpiRegistration?.replace(/\D/g, ''))) warnings.push('NO_INPI');

    // Contractual schedules (record 04) for every shift used, durations with the reduced night hour.
    const shiftBy = new Map(shifts.map(shift => [shift.id, shift]));
    const defaults = normalizeRuleParams({});
    const usedSchedules = new Map<string, AejSchedule>();
    const scheduleOf = (shiftId: string | null | undefined): string => {
      const shift = shiftId ? shiftBy.get(shiftId) : undefined;
      if (!shift) {
        if (!usedSchedules.has(NO_SCHEDULE)) usedSchedules.set(NO_SCHEDULE, { code: NO_SCHEDULE, durationMinutes: 0, pairs: [['00:00', '00:00']] });
        return NO_SCHEDULE;
      }
      if (!usedSchedules.has(shift.code)) {
        const plan = { workDate: '2026-01-05', dayType: 'WORK' as const, shift: { startMinute: parseClock(shift.startTime), endMinute: parseClock(shift.endTime), breakMinutes: shift.breakMinutes } };
        const pairs: [string, string][] = shift.breakStartTime ? [[shift.startTime, shift.breakStartTime], [shiftClock(shift.breakStartTime, shift.breakMinutes), shift.endTime]] : [[shift.startTime, shift.endTime]];
        usedSchedules.set(shift.code, { code: shift.code, durationMinutes: scheduledMinutes(plan, 'UTC', defaults), pairs });
      }
      return shift.code;
    };

    // Work-day cut: a mark belongs to the computed day whose first..last mark span contains it, else to its local date.
    const daysBy = new Map<string, typeof days>();
    for (const day of days) { const list = daysBy.get(day.employeeId); if (list) list.push(day); else daysBy.set(day.employeeId, [day]); }
    const minute = (at: Date): number => Math.floor(at.getTime() / 60_000) * 60_000;
    const dayOf = (employeeId: string, at: Date, markZone: string): string => {
      const time = minute(at);
      const hit = (daysBy.get(employeeId) ?? []).find(day => day.firstMarkAt && day.lastMarkAt && minute(day.firstMarkAt) <= time && time <= minute(day.lastMarkAt));
      return hit ? dayString(hit.workDate) : localDate(at, markZone);
    };
    const duplicateSeconds = (employeeId: string): number => {
      const code = profileBy.get(employeeId)?.ruleSetCode ?? 'BR-CLT';
      try { return normalizeRuleParams(ruleSets.find(set => set.code === code)?.params ?? {}).duplicateMarkSeconds; } catch { return defaults.duplicateMarkSeconds; }
    };
    const groups = new Map<string, { employeeId: string; workDate: string; items: { at: Date; valid: boolean; zone: string; clockId: string; source: string; reason: string | null }[] }>();
    for (const mark of marks) {
      const employeeId = mark.employeeId!, workDate = dayOf(employeeId, mark.markedAt, mark.timeZone);
      if (workDate < query.from || workDate > query.to) continue;
      const key = `${employeeId}|${workDate}`;
      const group = groups.get(key) ?? { employeeId, workDate, items: [] };
      group.items.push({ at: mark.markedAt, valid: mark.status === 'VALID', zone: mark.timeZone, clockId: mark.timeClockId, source: mark.source, reason: mark.status === 'VALID' ? mark.reason : mark.disregardReason });
      groups.set(key, group);
    }
    const dayRow = new Map(days.map(day => [`${day.employeeId}|${dayString(day.workDate)}`, day]));
    const aejMarks: AejMark[] = [];
    for (const group of groups.values()) {
      // Near-duplicate taps are ignored by the day computation; the AEJ shows them as disregarded with that reason.
      const window = duplicateSeconds(group.employeeId) * 1000;
      let lastKept: number | null = null;
      const items = [...group.items].sort((a, b) => a.at.getTime() - b.at.getTime()).map(item => {
        if (!item.valid) return item;
        const time = minute(item.at);
        if (lastKept !== null && time - lastKept <= window) return { ...item, valid: false, reason: 'Marcação em duplicidade' };
        lastKept = time;
        return item;
      });
      const day = dayRow.get(`${group.employeeId}|${group.workDate}`);
      const code = scheduleOf(day?.shiftId ?? profileBy.get(group.employeeId)?.defaultShiftId);
      for (const item of labelDayMarks(items)) {
        const included = item.source === 'ADJUSTMENT';
        aejMarks.push({ linkId: linkBy.get(group.employeeId)!, at: item.at, zone: item.zone, repId: repBy.get(item.clockId) ?? null, kind: item.kind, seq: item.seq, source: included ? 'I' : 'O', scheduleCode: code, reason: item.kind === 'D' || included ? item.reason ?? (included ? 'Marcação incluída' : 'Marcação desconsiderada') : null });
      }
    }
    if (usedSchedules.has(NO_SCHEDULE)) warnings.push('NO_SCHEDULE');

    // Record 07: DSR, unjustified absences and time-bank movements.
    const absences: AejAbsence[] = [];
    for (const day of days) {
      const linkId = linkBy.get(day.employeeId);
      if (!linkId) continue;
      if (day.dayType === 'DSR') absences.push({ linkId, type: 1, date: dayString(day.workDate) });
      if (day.status === 'ABSENT') absences.push({ linkId, type: 2, date: dayString(day.workDate) });
    }
    for (const entry of bank) {
      const linkId = linkBy.get(entry.employeeId);
      if (linkId && entry.minutes !== 0) absences.push({ linkId, type: 3, date: dayString(entry.workDate), minutes: Math.abs(entry.minutes), bankMove: entry.minutes > 0 ? 1 : 2 });
    }

    const program = aejProgram();
    if (!program.developerDocument || !program.developerName || !program.developerEmail) warnings.push('PTRP_DEVELOPER_NOT_CONFIGURED');
    const content = buildAej({ employer: { document, name: clocks.find(clock => clock.employerName)?.employerName ?? '' }, from: query.from, to: query.to, generatedAt: new Date(), zone, reps: clocks.map(clock => ({ id: repBy.get(clock.id)!, type: clock.kind === 'REP_C' ? 1 : 3, number: (clock.kind === 'REP_C' ? clock.serialNumber : clock.inpiRegistration) ?? '' })), links, schedules: [...usedSchedules.values()], marks: aejMarks, absences, program });
    if (audited) await this.prisma.auditLog.create({ data: { tenantId, actorUserId: actor.userId, action: 'time.aej.export', resourceType: 'time_clock', resourceId: clocks[0].id, summary: JSON.stringify({ employerDocument: document, from: query.from, to: query.to, employees: links.length, marks: aejMarks.length, warnings }) } });
    return { filename: `AEJ_${document}_${query.from.replace(/-/g, '')}_${query.to.replace(/-/g, '')}.txt`, content, warnings };
  }
}
