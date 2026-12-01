import { ConflictException } from '@nestjs/common';
import type { Prisma } from '@northstar/database';
import { dateRange, validateRequestedCorrection } from './attendance-time';

export async function applyAttendanceDecision(tx: Prisma.TransactionClient, tenantId: string, actorUserId: string, businessType: 'LEAVE_REQUEST' | 'ATTENDANCE_CORRECTION', businessId: string, workflowId: string, status: 'APPROVED' | 'REJECTED'): Promise<void> {
  const where = { id: businessId, tenantId, workflowId, status: 'PENDING' as const };
  if (businessType === 'LEAVE_REQUEST') {
    const request = await tx.leaveRequest.findFirst({ where, select: { employeeId: true, leaveTypeId: true, policyVersionId: true, leaveUnit: true, leaveUnits: true, employee: { select: { status: true } } } });
    if (!request) throw new ConflictException('Leave request is no longer awaiting this workflow');
    if (status === 'APPROVED' && !['ACTIVE', 'PENDING_EXIT'].includes(request.employee.status)) throw new ConflictException('Employee is unavailable for leave approval');
    const reservation = await tx.leaveBalanceEntry.findFirst({ where: { tenantId, requestId: businessId, kind: 'RESERVATION' }, select: { id: true, delta: true } });
    if (reservation) {
      const amount = reservation.delta.abs();
      if (status === 'APPROVED') {
        await tx.leaveBalanceEntry.create({ data: { tenantId, employeeId: request.employeeId, leaveTypeId: request.leaveTypeId, unit: request.leaveUnit ?? 'WORKDAY', requestId: businessId, policyVersionId: request.policyVersionId, kind: 'RELEASE', delta: amount, idempotencyKey: `leave:${businessId}:reservation-release`, sourceType: 'LEAVE_DECISION', sourceId: businessId, actorUserId } });
        await tx.leaveBalanceEntry.create({ data: { tenantId, employeeId: request.employeeId, leaveTypeId: request.leaveTypeId, unit: request.leaveUnit ?? 'WORKDAY', requestId: businessId, policyVersionId: request.policyVersionId, kind: 'CONSUMPTION', delta: reservation.delta, idempotencyKey: `leave:${businessId}:consume`, sourceType: 'LEAVE_DECISION', sourceId: businessId, actorUserId } });
      } else {
        await tx.leaveBalanceEntry.create({ data: { tenantId, employeeId: request.employeeId, leaveTypeId: request.leaveTypeId, unit: request.leaveUnit ?? 'WORKDAY', requestId: businessId, policyVersionId: request.policyVersionId, kind: 'RELEASE', delta: amount, idempotencyKey: `leave:${businessId}:reject-release`, sourceType: 'LEAVE_DECISION', sourceId: businessId, actorUserId } });
      }
    }
    const claimed = await tx.leaveRequest.updateMany({ where, data: { status } });
    if (!claimed.count) throw new ConflictException('Leave request changed concurrently');
    return;
  }
  const request = await tx.attendanceCorrection.findFirst({
    where, select: { employeeId: true, workDate: true, requestedAt: true, businessTimeZone: true, punchType: true, employee: { select: { status: true } } },
  });
  if (!request) throw new ConflictException('Correction is no longer awaiting this workflow');
  if (status === 'APPROVED') {
    if (!['ACTIVE', 'PENDING_EXIT'].includes(request.employee.status)) throw new ConflictException('Employee is unavailable for correction approval');
    if (!request.businessTimeZone) throw new ConflictException('Legacy correction has no business time zone; withdraw and recreate it');
    try { validateRequestedCorrection(request.workDate.toISOString().slice(0, 10), request.requestedAt, request.businessTimeZone); }
    catch { throw new ConflictException('Saved correction date/time is invalid; withdraw and recreate it'); }
    const day = request.workDate.toISOString().slice(0, 10);
    const range = dateRange(day, day, request.businessTimeZone);
    const existing = await tx.attendancePunch.findFirst({
      where: { tenantId, employeeId: request.employeeId, type: request.punchType, occurredAt: { gte: range.from, lt: range.to } },
      select: { id: true },
    });
    if (existing) throw new ConflictException('A punch already exists for this company date and type');
  }
  const claimed = await tx.attendanceCorrection.updateMany({ where, data: { status } });
  if (!claimed.count) throw new ConflictException('Correction changed concurrently');
  if (status === 'APPROVED') await tx.attendancePunch.create({ data: {
    tenantId, employeeId: request.employeeId, type: request.punchType, occurredAt: request.requestedAt,
    source: 'CORRECTION', idempotencyKey: `correction:${businessId}`, workDate: request.workDate,
    businessTimeZone: request.businessTimeZone, recordedAt: new Date(),
  } });
}
