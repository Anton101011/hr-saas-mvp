import { ConflictException } from '@nestjs/common';
import { createHash } from 'node:crypto';
import type { Prisma } from '@northstar/database';
import { writeLocalizedNotifications } from '../notifications/notification-writer';
import { localDate } from './time-engine';

type Tx = Prisma.TransactionClient;

/** The tenant's REP-P for an establishment: same employer document as `homeClockId`, else the first active one (created on demand). */
export async function repPFor(tx: Tx, tenantId: string, homeClockId: string | null): Promise<string> {
  const home = homeClockId ? await tx.timeClock.findFirst({ where: { tenantId, id: homeClockId }, select: { id: true, kind: true, employerDocument: true } }) : null;
  if (home?.kind === 'REP_P') return home.id;
  const match = await tx.timeClock.findFirst({ where: { tenantId, kind: 'REP_P', active: true, ...(home?.employerDocument ? { employerDocument: home.employerDocument } : {}) }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }], select: { id: true } });
  if (match) return match.id;
  if (home?.employerDocument) return repPFor(tx, tenantId, null);
  const tenant = await tx.tenant.findUniqueOrThrow({ where: { id: tenantId }, select: { businessTimeZone: true } });
  return (await tx.timeClock.upsert({ where: { tenantId_code: { tenantId, code: 'MAIN' } }, create: { tenantId, code: 'MAIN', name: 'REP-P principal', timeZone: tenant.businessTimeZone }, update: {}, select: { id: true } })).id;
}

/**
 * Asks employees to confirm their timesheet of `period`: every active account with days in it, or only `employeeIds`
 * (a reminder). Returns how many were notified.
 */
export async function notifyTimesheet(tx: Tx, tenantId: string, period: { id: string; startDate: Date; endDate: Date }, employeeIds: string[] | null): Promise<number> {
  const users = await tx.user.findMany({ where: { tenantId, status: 'ACTIVE', employee: { status: { in: ['ACTIVE', 'PENDING_EXIT'] }, ...(employeeIds ? { id: { in: employeeIds } } : {}), attendanceDays: { some: { workDate: { gte: period.startDate, lte: period.endDate } } } } }, select: { id: true } });
  await writeLocalizedNotifications(tx, users.map(user => ({ tenantId, recipientUserId: user.id, eventType: 'TIMESHEET_READY', businessType: 'ATTENDANCE_PERIOD', businessId: period.id, ...(employeeIds ? { variant: 'REMINDER' } : {}) })));
  return users.length;
}

export async function periodLocked(tx: Tx, tenantId: string, day: string): Promise<boolean> {
  const date = new Date(`${day}T00:00:00.000Z`);
  return !!await tx.attendancePeriod.findFirst({ where: { tenantId, status: { in: ['CLOSED', 'EXPORTED'] }, startDate: { lte: date }, endDate: { gte: date } }, select: { id: true } });
}

/**
 * Included mark ("marcação incluída", Portaria 671 art. 83): treatment, not a REP record — no NSR, never in the AFD,
 * reported in the AEJ as source "I" with its reason. Attributed to the employee's establishment for the AEJ.
 */
export async function insertAdjustment(tx: Tx, input: { tenantId: string; actorUserId: string; employeeId: string; markedAt: Date; reason: string; idempotencyKey: string }) {
  const prior = await tx.timeMark.findFirst({ where: { tenantId: input.tenantId, employeeId: input.employeeId, idempotencyKey: input.idempotencyKey } });
  if (prior) return prior;
  const profile = await tx.employeeTimeProfile.findFirst({ where: { tenantId: input.tenantId, employeeId: input.employeeId }, select: { timeClockId: true, site: { select: { timeZone: true } } } });
  const clockId = profile?.timeClockId ?? await repPFor(tx, input.tenantId, null);
  const clock = await tx.timeClock.findFirstOrThrow({ where: { id: clockId }, select: { timeZone: true } });
  const zone = profile?.site?.timeZone ?? clock.timeZone;
  if (await periodLocked(tx, input.tenantId, localDate(input.markedAt, zone))) throw new ConflictException('The mark falls in a closed period');
  const duplicate = await tx.timeMark.findFirst({ where: { tenantId: input.tenantId, employeeId: input.employeeId, status: 'VALID', markedAt: { gte: new Date(input.markedAt.getTime() - 60_000), lte: new Date(input.markedAt.getTime() + 60_000) } }, select: { id: true } });
  if (duplicate) throw new ConflictException('A valid mark already exists within one minute of this time');
  const recordedAt = new Date();
  const hash = createHash('sha256').update([input.employeeId, input.markedAt.toISOString(), recordedAt.toISOString(), input.reason, input.actorUserId].join('|')).digest('hex');
  const row = await tx.timeMark.create({ data: { tenantId: input.tenantId, employeeId: input.employeeId, timeClockId: clockId, nsr: null, markedAt: input.markedAt, recordedAt, timeZone: zone, source: 'ADJUSTMENT', warnings: [], idempotencyKey: input.idempotencyKey, prevHash: '', hash, reason: input.reason, createdByUserId: input.actorUserId } });
  await tx.auditLog.create({ data: { tenantId: input.tenantId, actorUserId: input.actorUserId, action: 'time.mark.adjust', resourceType: 'time_mark', resourceId: row.id, summary: JSON.stringify({ employeeId: input.employeeId, markedAt: input.markedAt.toISOString(), reason: input.reason }) } });
  return row;
}

export async function applyAttendanceDecision(tx: Tx, tenantId: string, actorUserId: string, businessType: 'LEAVE_REQUEST' | 'ATTENDANCE_CORRECTION', businessId: string, workflowId: string, status: 'APPROVED' | 'REJECTED'): Promise<void> {
  const where = { id: businessId, tenantId, workflowId, status: 'PENDING' as const };
  if (businessType === 'LEAVE_REQUEST') {
    const request = await tx.leaveRequest.findFirst({ where, select: { employeeId: true, leaveTypeId: true, policyVersionId: true, leaveUnit: true, leaveUnits: true, employee: { select: { status: true } } } });
    if (!request) throw new ConflictException('Leave request is no longer awaiting this workflow');
    if (status === 'APPROVED' && !['ACTIVE', 'PENDING_EXIT'].includes(request.employee.status)) throw new ConflictException('Employee is unavailable for leave approval');
    const reservation = await tx.leaveBalanceEntry.findFirst({ where: { tenantId, requestId: businessId, kind: 'RESERVATION' }, select: { id: true, delta: true } });
    if (reservation) {
      const entry = (kind: 'RELEASE' | 'CONSUMPTION', delta: Prisma.Decimal, key: string) => ({ tenantId, employeeId: request.employeeId, leaveTypeId: request.leaveTypeId, unit: request.leaveUnit ?? 'WORKDAY', requestId: businessId, policyVersionId: request.policyVersionId, kind, delta, idempotencyKey: `leave:${businessId}:${key}`, sourceType: 'LEAVE_DECISION', sourceId: businessId, actorUserId });
      if (status === 'APPROVED') {
        await tx.leaveBalanceEntry.create({ data: entry('RELEASE', reservation.delta.abs(), 'reservation-release') });
        await tx.leaveBalanceEntry.create({ data: entry('CONSUMPTION', reservation.delta, 'consume') });
      } else await tx.leaveBalanceEntry.create({ data: entry('RELEASE', reservation.delta.abs(), 'reject-release') });
    }
    const claimed = await tx.leaveRequest.updateMany({ where, data: { status } });
    if (!claimed.count) throw new ConflictException('Leave request changed concurrently');
    return;
  }
  const request = await tx.attendanceCorrection.findFirst({ where, select: { employeeId: true, requestedAt: true, reason: true, employee: { select: { status: true } } } });
  if (!request) throw new ConflictException('Correction is no longer awaiting this workflow');
  let markId: string | null = null;
  if (status === 'APPROVED') {
    if (!['ACTIVE', 'PENDING_EXIT'].includes(request.employee.status)) throw new ConflictException('Employee is unavailable for correction approval');
    markId = (await insertAdjustment(tx, { tenantId, actorUserId, employeeId: request.employeeId, markedAt: request.requestedAt, reason: `Correção aprovada: ${request.reason}`.slice(0, 500), idempotencyKey: `correction:${businessId}` })).id;
  }
  const claimed = await tx.attendanceCorrection.updateMany({ where, data: { status, markId } });
  if (!claimed.count) throw new ConflictException('Correction changed concurrently');
}
