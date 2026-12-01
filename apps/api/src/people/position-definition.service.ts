import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@northstar/database';
import { ActorContext } from '../auth/auth.types';
import { rolesForPermission } from '../platform/authorization-policy';
import { fteUnits, PositionLedgerService } from '../platform/position-ledger.service';
import { PrismaService } from '../prisma.service';
import { JobVersionDto, PositionCapacityDto, PositionVersionDto } from './position-ledger.dto';

@Injectable()
export class PositionDefinitionService {
  constructor(private readonly prisma: PrismaService, private readonly ledger: PositionLedgerService) {}

  private authorize(actor: ActorContext) {
    if (!rolesForPermission(actor.roles, 'organization.update').some(role => role.dataScope === 'TENANT')) throw new ForbiddenException('Tenant-wide organization.update is required');
  }
  private activation(value?: string) {
    const now = new Date();
    const at = value ? new Date(value) : now;
    if (!Number.isFinite(at.getTime()) || (value && at < now)) throw new BadRequestException('Use a future effectiveAt or omit it for immediate publication; historical corrections are not supported');
    return at;
  }
  private async record(tx: Prisma.TransactionClient, actor: ActorContext, action: string, id: string, before: unknown, after: unknown) {
    await tx.auditLog.create({ data: { tenantId: actor.tenantId, actorUserId: actor.userId, action, resourceType: 'position_ledger', resourceId: id, summary: JSON.stringify({ before, after }) } });
  }

  async snapshot(tenantId: string, positionId: string, at: Date) {
    return this.prisma.$transaction(tx => this.ledger.snapshot(tx, tenantId, positionId, at), { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
  }
  positionVersions(tenantId: string, positionId: string) {
    return this.prisma.positionVersion.findMany({ where: { tenantId, positionId }, orderBy: { validFrom: 'asc' } });
  }
  capacities(tenantId: string, positionId: string) {
    return this.prisma.positionCapacity.findMany({ where: { tenantId, positionId }, orderBy: { validFrom: 'asc' } });
  }
  jobVersions(tenantId: string, jobId: string) {
    return this.prisma.jobVersion.findMany({ where: { tenantId, jobId }, orderBy: { validFrom: 'asc' } });
  }

  async publishJob(actor: ActorContext, jobId: string, input: JobVersionDto) {
    this.authorize(actor);
    const at = this.activation(input.effectiveAt);
    return this.prisma.$transaction(async tx => {
      const current = await tx.jobVersion.findFirst({ where: { tenantId: actor.tenantId, jobId }, orderBy: { validFrom: 'desc' } });
      if (!current) throw new NotFoundException('Job version baseline not found');
      if (at <= current.validFrom) throw new ConflictException('New definition must follow the latest scheduled version');
      const familyId = input.familyId ?? current.familyId, categoryId = input.categoryId ?? current.categoryId, sequenceId = input.sequenceId ?? current.sequenceId;
      if (familyId && !await tx.jobFamily.findFirst({ where: { tenantId: actor.tenantId, id: familyId, active: true } })) throw new BadRequestException('Active job family is required');
      if (categoryId) {
        const category = await tx.jobCategory.findFirst({ where: { tenantId: actor.tenantId, id: categoryId, active: true } });
        if (!category || category.familyId !== familyId) throw new BadRequestException('Job category must belong to the selected active family');
      }
      if (sequenceId && !await tx.careerSequence.findFirst({ where: { tenantId: actor.tenantId, id: sequenceId, active: true } })) throw new BadRequestException('Active career sequence is required');
      await tx.jobVersion.update({ where: { id: current.id }, data: { validTo: at } });
      const version = await tx.jobVersion.create({ data: { tenantId: actor.tenantId, jobId, familyId, categoryId, sequenceId, title: input.title.trim(), description: input.description?.trim() ?? current.description, active: input.active ?? current.active, validFrom: at, reason: input.reason.trim() } });
      if (at <= new Date()) await tx.job.update({ where: { id: jobId }, data: { title: version.title, description: version.description, active: version.active } });
      await this.record(tx, actor, 'job.version.publish', jobId, current, version);
      return version;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }

  async publishPosition(actor: ActorContext, positionId: string, input: PositionVersionDto) {
    this.authorize(actor);
    const at = this.activation(input.effectiveAt);
    return this.prisma.$transaction(tx => this.publishPositionInTransaction(tx, actor, positionId, input, at), { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }

  async publishPositionInTransaction(tx: Prisma.TransactionClient, actor: ActorContext, positionId: string, input: PositionVersionDto, at: Date) {
    this.authorize(actor);

    const current = await tx.positionVersion.findFirst({ where: { tenantId: actor.tenantId, positionId }, orderBy: { validFrom: 'desc' } });
    if (!current) throw new NotFoundException('Position version baseline not found');
    if (at <= current.validFrom) throw new ConflictException('New definition must follow the latest scheduled version');
    const orgUnitId = input.orgUnitId ?? current.orgUnitId, jobId = input.jobId === undefined ? current.jobId : input.jobId, gradeId = input.gradeId === undefined ? current.gradeId : input.gradeId, costCenterId = input.costCenterId === undefined ? current.costCenterId : input.costCenterId;
    const orgVersions = await tx.orgUnitVersion.findMany({ where: { tenantId: actor.tenantId, orgUnitId, recordedTo: null, OR: [{ validTo: null }, { validTo: { gt: at } }] }, orderBy: { validFrom: 'asc' } });
    let cursor = at.getTime();
    for (const org of orgVersions) {
      if (org.validFrom.getTime() > cursor || !org.active) break;
      cursor = org.validTo?.getTime() ?? Infinity;
    }
    if (cursor !== Infinity) throw new BadRequestException('Active organization must cover the complete position period');
    if (jobId) {
      const jobs = await tx.jobVersion.findMany({ where: { tenantId: actor.tenantId, jobId, OR: [{ validTo: null }, { validTo: { gt: at } }] }, orderBy: { validFrom: 'asc' } });
      let jobEnd = at.getTime();
      for (const job of jobs) { if (job.validFrom.getTime() > jobEnd || !job.active) break; jobEnd = job.validTo?.getTime() ?? Infinity; }
      if (jobEnd !== Infinity) throw new BadRequestException('Active job must cover the complete position period');
    }
    if (gradeId && !await tx.grade.findFirst({ where: { tenantId: actor.tenantId, id: gradeId, active: true } })) throw new BadRequestException('Active grade is required');
    if (costCenterId && !await tx.costCenter.findFirst({ where: { tenantId: actor.tenantId, id: costCenterId, active: true } })) throw new BadRequestException('Active cost center is required');
    if (orgUnitId !== current.orgUnitId) {
      const [assignments, requests] = await Promise.all([
        tx.employmentAssignment.count({ where: { tenantId: actor.tenantId, positionId, cancelledAt: null, OR: [{ validTo: null }, { validTo: { gt: at } }] } }),
        tx.hCRequest.count({ where: { tenantId: actor.tenantId, positionId, status: { in: ['DRAFT','PENDING','APPROVED'] } } }),
      ]);
      if (assignments || requests) throw new ConflictException('Live assignments and open HC requests must be resolved before moving a position');
    }
    if (input.active === false && await tx.hCRequest.count({ where: { tenantId: actor.tenantId, positionId, status: { in: ['DRAFT', 'PENDING', 'APPROVED'] } } })) throw new ConflictException('Open HC requests must be resolved before closing this position');
    if (input.active === false) {
      const [lines, personal] = await Promise.all([
        tx.positionReportingRelation.count({ where: { tenantId: actor.tenantId, cancelledAt: null, AND: [{ OR: [{ sourcePositionId: positionId }, { targetPositionId: positionId }] }, { OR: [{ validTo: null }, { validTo: { gt: at } }] }] } }),
        tx.assignmentReportingOverride.count({ where: { tenantId: actor.tenantId, targetPositionId: positionId, cancelledAt: null, OR: [{ validTo: null }, { validTo: { gt: at } }] } }),
      ]);
      if (lines || personal) throw new ConflictException('Reporting relationships must be ended or redirected before closing the position');
      const [leaders, jds] = await Promise.all([
        tx.orgLeadershipBinding.count({ where: { tenantId: actor.tenantId, positionId, cancelledAt: null, OR: [{ validTo: null }, { validTo: { gt: at } }] } }),
        tx.positionJDAssignment.count({ where: { tenantId: actor.tenantId, positionId, cancelledAt: null, OR: [{ validTo: null }, { validTo: { gt: at } }] } }),
      ]);
      if (leaders || jds) throw new ConflictException('Leadership and JD assignments must be ended before closing the position');
    }
    await tx.positionVersion.update({ where: { id: current.id }, data: { validTo: at } });
    const version = await tx.positionVersion.create({ data: { tenantId: actor.tenantId, positionId, jobId, orgUnitId, gradeId, costCenterId, title: input.title?.trim() ?? current.title, active: input.active ?? current.active, allowMultipleHolders: input.allowMultipleHolders ?? current.allowMultipleHolders, validFrom: at, reason: input.reason.trim() } });
    await this.ledger.assertAvailable(tx, actor.tenantId, positionId, null, at, null);
    if (!version.active && await tx.employmentAssignment.count({ where: { tenantId: actor.tenantId, positionId, cancelledAt: null, OR: [{ validTo: null }, { validTo: { gt: at } }] } })) throw new ConflictException('Current/future assignments must be ended before closing the position');
    if (at <= new Date()) await tx.position.update({ where: { id: positionId }, data: { title: version.title, active: version.active, orgUnitId: version.orgUnitId, jobId: version.jobId } });
    await this.record(tx, actor, 'position.version.publish', positionId, current, version);
    return version;
  }

  async publishCapacity(actor: ActorContext, positionId: string, input: PositionCapacityDto) {
    this.authorize(actor);
    const at = this.activation(input.effectiveAt);
    return this.prisma.$transaction(tx => this.publishCapacityInTransaction(tx, actor, positionId, input, at), { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }

  async publishCapacityInTransaction(tx: Prisma.TransactionClient, actor: ActorContext, positionId: string, input: PositionCapacityDto, at: Date) {
    this.authorize(actor);
      const current = await tx.positionCapacity.findFirst({ where: { tenantId: actor.tenantId, positionId }, orderBy: { validFrom: 'desc' } });
      if (!current) throw new NotFoundException('Position capacity baseline not found');
      if (at <= current.validFrom) throw new ConflictException('New capacity must follow the latest scheduled period');
      await tx.positionCapacity.update({ where: { id: current.id }, data: { validTo: at } });
      const capacity = await tx.positionCapacity.create({ data: { tenantId: actor.tenantId, positionId, approvedHc: input.approvedHc, approvedFte: input.approvedFte, validFrom: at, reason: input.reason.trim() } });
      await this.ledger.assertAvailable(tx, actor.tenantId, positionId, null, at, null);
      const budgets = await tx.hCBudget.findMany({ where: { tenantId: actor.tenantId, positionId, fiscalYear: { gte: at.getUTCFullYear() } } });
      for (const budget of budgets) {
        const start = new Date(Math.max(at.getTime(), Date.UTC(budget.fiscalYear, 0, 1)));
        const end = new Date(Date.UTC(budget.fiscalYear + 1, 0, 1));
        if (await this.ledger.budgetUsage(tx, budget, start, end) > capacity.approvedHc) throw new ConflictException('Submitted HC requests must be resolved before reducing this position capacity');
        if (Math.round(await this.ledger.budgetFteUsage(tx, budget, start, end) * 1000) > fteUnits(capacity.approvedFte)) throw new ConflictException('Submitted recruiting FTE must be resolved before reducing this position FTE capacity');
      }
      if (at <= new Date()) await tx.position.update({ where: { id: positionId }, data: { maxOccupants: capacity.approvedHc } });
      await this.record(tx, actor, 'position.capacity.publish', positionId, current, capacity);
      return capacity;
  }
}
