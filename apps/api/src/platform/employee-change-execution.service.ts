import { endEmployeeAffiliations } from './employee-affiliations';
import { assertProjectAllocationCapacity } from './project-allocation-policy';
import { isDeepStrictEqual } from 'node:util';
import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@northstar/database';
import { ActorContext } from '../auth/auth.types';
import { effectiveAt, fteUnits, overlaps, PositionLedgerService } from './position-ledger.service';
import { employeeMutationAudit, employeeWorkProfile } from './employee-work-profile';

export type EmployeeChangeRequest = {
  type: 'TRANSFER' | 'SEPARATION'; targetPositionId?: string; workloadFte?: number; hcUnits?: number;
  separationType?: 'VOLUNTARY' | 'INVOLUNTARY' | 'OTHER'; reason: string;
};

@Injectable()
export class EmployeeChangeExecutionService {
  constructor(private readonly ledger: PositionLedgerService) {}

  async prepareInTransaction(tx: Prisma.TransactionClient, actor: ActorContext, employeeId: string, request: EmployeeChangeRequest, now = new Date(), expectedBaseline?: Prisma.JsonValue) {
    if (!['TRANSFER', 'SEPARATION'].includes(request.type) || !request.reason?.trim()) throw new BadRequestException('Employee change type and reason are required');
    const employee = await tx.employee.findFirst({ where: { tenantId: actor.tenantId, id: employeeId, status: { in: request.type === 'TRANSFER' ? ['ACTIVE', 'PENDING_EXIT'] : ['ACTIVE', 'SUSPENDED', 'PENDING_EXIT'] } } });
    if (!employee) {
      if (expectedBaseline !== undefined) throw new ConflictException('Employee employment changed after submission; reject and submit a fresh request');
      throw new NotFoundException('Active employee not found');
    }
    if (employee.userId === actor.userId) throw new ForbiddenException('Another authorized HR must maintain your employment change');
    const primary = await tx.employmentAssignment.findFirst({ where: { tenantId: actor.tenantId, employeeId, kind: 'PRIMARY', cancelledAt: null, ...effectiveAt(now) } });
    const baseline = { employeeId, status: employee.status, orgUnitId: employee.orgUnitId, positionId: employee.positionId, primaryAssignmentId: primary?.id ?? null,
      primaryAssignment: primary ? { id: primary.id, positionId: primary.positionId, validFrom: primary.validFrom.toISOString(), validTo: primary.validTo?.toISOString() ?? null, workloadFte: Number(primary.workloadFte), hcUnits: primary.hcUnits } : null };
    if (expectedBaseline !== undefined && !isDeepStrictEqual(baseline, expectedBaseline)) throw new ConflictException('Employee employment changed after submission; reject and submit a fresh request');
    let target: Awaited<ReturnType<PositionLedgerService['snapshot']>> | null = null;
    let endingIds: string[] = [], workloadFte = 0, hcUnits = 0;
    if (request.type === 'TRANSFER') {
      if (!request.targetPositionId) throw new BadRequestException('Transfer target is required');
      if (employee.positionId === request.targetPositionId) throw new BadRequestException('Transfer target must differ from the current primary position');
      if (!primary || primary.validFrom >= now) throw new ConflictException('Reconcile the current primary assignment before transfer');
      if (primary.positionId !== undefined && primary.positionId !== employee.positionId) throw new ConflictException('Primary assignment and employee profile disagree');
      if (await tx.employmentAssignment.count({ where: { tenantId: actor.tenantId, employeeId, kind: 'PRIMARY', cancelledAt: null, validFrom: { gt: now } } })) throw new ConflictException('Resolve scheduled primary assignments before immediate transfer');
      try { target = await this.ledger.snapshot(tx, actor.tenantId, request.targetPositionId, now); }
      catch (error) { if (error instanceof NotFoundException) throw new ConflictException('Target position or its effective organization/capacity is unavailable'); throw error; }
      if (target.active === false || !target.orgUnit.active) throw new ConflictException('Target position and organization must be effective');
      const targetAssignments = await tx.employmentAssignment.findMany({ where: { tenantId: actor.tenantId, employeeId, positionId: target.id, cancelledAt: null, ...overlaps(now, primary.validTo) } });
      if (targetAssignments.some(item => item.validFrom >= now)) throw new ConflictException('Resolve future target-position assignments before transfer');
      endingIds = [primary.id, ...targetAssignments.map(item => item.id)];
      workloadFte = request.workloadFte ?? Number(primary.workloadFte); hcUnits = request.hcUnits ?? primary.hcUnits;
      await assertProjectAllocationCapacity(tx, actor.tenantId, employeeId, now, primary.validTo, workloadFte);
      await this.ledger.assertAvailable(tx, actor.tenantId, target.id, { validFrom: now, validTo: primary.validTo, hc: hcUnits, fteUnits: fteUnits(workloadFte), holders: 1 }, now, primary.validTo, { excludeLegacyEmployeeId: employeeId, excludeAssignmentIds: endingIds });
    } else if (!['VOLUNTARY', 'INVOLUNTARY', 'OTHER'].includes(request.separationType ?? '')) {
      throw new BadRequestException('Separation type is required');
    }
    return { employee, primary, baseline, now, target, endingIds, workloadFte, hcUnits };
  }

  private async endAssignmentSources(tx: Prisma.TransactionClient, tenantId: string, ids: string[], now: Date) {
    await tx.assignmentReportingOverride.updateMany({ where: { tenantId, sourceAssignmentId: { in: ids }, cancelledAt: null, validFrom: { gte: now } }, data: { cancelledAt: now } });
    await tx.assignmentReportingOverride.updateMany({ where: { tenantId, sourceAssignmentId: { in: ids }, cancelledAt: null, validFrom: { lt: now }, OR: [{ validTo: null }, { validTo: { gt: now } }] }, data: { validTo: now } });
    await tx.positionReservation?.updateMany({ where: { tenantId, plannedAssignmentId: { in: ids }, status: 'RESERVED' }, data: { status: 'RELEASED', endedAt: now } });
  }

  private async applyTransfer(tx: Prisma.TransactionClient, actor: ActorContext, employeeId: string, request: EmployeeChangeRequest, context: Awaited<ReturnType<EmployeeChangeExecutionService['prepareInTransaction']>>) {
    const { primary, target, now, endingIds, workloadFte, hcUnits } = context;
    if (!primary || !target) throw new ConflictException('Transfer context is unavailable');
    await tx.employmentAssignment.updateMany({ where: { tenantId: actor.tenantId, id: { in: endingIds } }, data: { validTo: now } });
    await this.endAssignmentSources(tx, actor.tenantId, endingIds, now);
    const assignment = await tx.employmentAssignment.create({ data: { tenantId: actor.tenantId, employeeId, positionId: target.id, kind: 'PRIMARY', workloadFte, hcUnits, validFrom: now, validTo: primary.validTo, reason: request.reason.trim() } });
    await assertProjectAllocationCapacity(tx, actor.tenantId, employeeId, now, primary.validTo);
    const employee = await tx.employee.update({ where: { id: employeeId }, data: { orgUnitId: target.orgUnitId, positionId: target.id, supervisorUserId: null } });
    return { employee: employeeWorkProfile(employee), assignment, endedAssignmentIds: endingIds, effectiveAt: now };
  }

  async transferInTransaction(tx: Prisma.TransactionClient, actor: ActorContext, employeeId: string, request: Omit<EmployeeChangeRequest, 'type'>) {
    const input = { ...request, type: 'TRANSFER' as const };
    const context = await this.prepareInTransaction(tx, actor, employeeId, input);
    const result = await this.applyTransfer(tx, actor, employeeId, input, context);
    const change = await tx.employeeChange.create({ data: { tenantId: actor.tenantId, employeeId, actorUserId: actor.userId, type: 'TRANSFER', effectiveOn: context.now, reason: input.reason.trim(), before: context.baseline, after: { ...input, status: 'APPROVED' } } });
    await tx.auditLog.create({ data: { tenantId: actor.tenantId, actorUserId: actor.userId, action: 'employee.transfer', resourceType: 'employee', resourceId: employeeId, summary: JSON.stringify({ changeId: change.id, before: context.baseline, ...result, employee: employeeMutationAudit(result.employee), reason: input.reason.trim() }) } });
    return { ...result, changeId: change.id };
  }

  private async assertAdministratorRemains(tx: Prisma.TransactionClient, tenantId: string, userId: string | null) {
    if (!userId) return;
    const administrator = { active: true, code: 'workspace_admin', isSystem: true };
    if (!await tx.userRole.count({ where: { tenantId, userId, role: administrator } })) return;
    const others = await tx.user.count({ where: { tenantId, id: { not: userId }, status: 'ACTIVE', OR: [{ employee: null }, { employee: { status: { notIn: ['SUSPENDED', 'SEPARATED', 'CANCELLED'] } } }], roleAssignments: { some: { role: administrator } } } });
    if (!others) throw new ConflictException('The last available workspace administrator cannot be separated');
  }

  async decideInTransaction(tx: Prisma.TransactionClient, actor: ActorContext, changeId: string, workflowId: string, status: 'APPROVED' | 'REJECTED') {
    const change = await tx.employeeChange.findFirst({ where: { id: changeId, tenantId: actor.tenantId, workflowId } });
    if (!change) throw new NotFoundException('Employee change request not found');
    const request = change.after as unknown as EmployeeChangeRequest & { status: string };
    if (request.status !== 'PENDING' || request.type !== change.type) throw new ConflictException('Employee change is no longer awaiting approval');
    let result: { employee: ReturnType<typeof employeeWorkProfile>; assignment?: Prisma.EmploymentAssignmentGetPayload<{}>; endedAssignmentIds: string[]; effectiveAt: Date } | null = null;
    const now = new Date();
    if (status === 'APPROVED') {
      const context = await this.prepareInTransaction(tx, actor, change.employeeId, request, now, change.before);
      if (request.type === 'TRANSFER') result = await this.applyTransfer(tx, actor, change.employeeId, request, context);
      else {
        await this.assertAdministratorRemains(tx, actor.tenantId, context.employee.userId);
        const assignments = await tx.employmentAssignment.findMany({ where: { tenantId: actor.tenantId, employeeId: change.employeeId, cancelledAt: null, OR: [{ validTo: null }, { validTo: { gt: now } }] } });
        await tx.employmentAssignment.updateMany({ where: { tenantId: actor.tenantId, employeeId: change.employeeId, cancelledAt: null, validFrom: { gte: now } }, data: { cancelledAt: now } });
        await tx.employmentAssignment.updateMany({ where: { tenantId: actor.tenantId, employeeId: change.employeeId, cancelledAt: null, validFrom: { lt: now }, OR: [{ validTo: null }, { validTo: { gt: now } }] }, data: { validTo: now } });
        await this.endAssignmentSources(tx, actor.tenantId, assignments.map(item => item.id), now);
        await tx.positionReservation.updateMany({ where: { tenantId: actor.tenantId, employeeId: change.employeeId, status: 'RESERVED' }, data: { status: 'RELEASED', endedAt: now } });
        await endEmployeeAffiliations(tx, actor.tenantId, change.employeeId, now);
        const employee = await tx.employee.update({ where: { id: change.employeeId }, data: { status: 'SEPARATED', supervisorUserId: null } });
        result = { employee: employeeWorkProfile(employee), endedAssignmentIds: assignments.map(item => item.id), effectiveAt: now };
      }
    }
    const claimed = await tx.employeeChange.updateMany({ where: { id: change.id, tenantId: actor.tenantId, workflowId, after: { path: ['status'], equals: 'PENDING' } }, data: { after: { ...request, status, ...(status === 'APPROVED' ? { executedAt: now.toISOString() } : {}) }, ...(status === 'APPROVED' ? { effectiveOn: now } : {}) } });
    if (!claimed.count) throw new ConflictException('Employee change has already been decided');
    await tx.auditLog.create({ data: { tenantId: actor.tenantId, actorUserId: actor.userId, action: `employee.change.${status.toLowerCase()}`, resourceType: 'employee_change', resourceId: change.id, summary: JSON.stringify({ workflowId, before: change.before, request, status, result: result ? { ...result, employee: employeeMutationAudit(result.employee) } : null, effectiveAt: status === 'APPROVED' ? now : null }) } });
    return result;
  }
}
