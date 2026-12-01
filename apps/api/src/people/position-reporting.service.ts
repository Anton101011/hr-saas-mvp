import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@northstar/database';
import { ActorContext } from '../auth/auth.types';
import { rolesForPermission } from '../platform/authorization-policy';
import { createsTimedCycle, resolveReporting } from '../platform/position-ledger-policy';
import { effectiveAt, overlaps, PositionLedgerService } from '../platform/position-ledger.service';
import { PrismaService } from '../prisma.service';
import { ReportingOverrideDto, ReportingRelationDto } from './position-ledger.dto';

@Injectable()
export class PositionReportingService {
  constructor(private readonly prisma: PrismaService, private readonly ledger: PositionLedgerService) {}
  private authorize(actor: ActorContext, permission: string) {
    if (!rolesForPermission(actor.roles, permission).some(role => role.dataScope === 'TENANT')) throw new ForbiddenException(`Tenant-wide ${permission} is required`);
  }
  private period(input: ReportingRelationDto) {
    const validFrom = new Date(input.validFrom), validTo = input.validTo ? new Date(input.validTo) : null;
    if (validTo && validTo <= validFrom) throw new BadRequestException('Reporting end must be later than its start');
    return { validFrom, validTo };
  }
  listRelations(tenantId: string, sourcePositionId: string, at?: Date) {
    return this.prisma.positionReportingRelation.findMany({ where: { tenantId, sourcePositionId, ...(at ? { cancelledAt: null, ...effectiveAt(at) } : {}) }, orderBy: { validFrom: 'asc' } });
  }
  listOverrides(actor: ActorContext, sourceAssignmentId: string) {
    this.authorize(actor, 'employees.update');
    return this.prisma.assignmentReportingOverride.findMany({ where: { tenantId: actor.tenantId, sourceAssignmentId }, orderBy: { validFrom: 'asc' } });
  }

  async createRelation(actor: ActorContext, sourcePositionId: string, input: ReportingRelationDto) {
    this.authorize(actor, 'organization.update');
    const period = this.period(input);
    if (sourcePositionId === input.targetPositionId) throw new BadRequestException('A position cannot report to itself');
    return this.prisma.$transaction(async tx => {
      await this.ledger.assertDefinitionRange(tx, actor.tenantId, sourcePositionId, period.validFrom, period.validTo);
      await this.ledger.assertDefinitionRange(tx, actor.tenantId, input.targetPositionId, period.validFrom, period.validTo);
      if (input.type === 'SOLID') {
        const [defaults, personal] = await Promise.all([
          tx.positionReportingRelation.findMany({ where: { tenantId: actor.tenantId, type: 'SOLID', cancelledAt: null, ...overlaps(period.validFrom, period.validTo) } }),
          tx.assignmentReportingOverride.findMany({ where: { tenantId: actor.tenantId, type: 'SOLID', cancelledAt: null, sourceAssignment: { cancelledAt: null }, ...overlaps(period.validFrom, period.validTo) }, include: { sourceAssignment: { select: { positionId: true } } } }),
        ]);
        const edges = [...defaults, ...personal.map(item => ({ ...item, sourcePositionId: item.sourceAssignment.positionId }))];
        if (createsTimedCycle(edges, { ...period, sourcePositionId, targetPositionId: input.targetPositionId })) throw new ConflictException('Solid reporting relationships would form a time-overlapping cycle');
      }
      const relation = await tx.positionReportingRelation.create({ data: { tenantId: actor.tenantId, sourcePositionId, targetPositionId: input.targetPositionId, type: input.type, contextLabel: input.contextLabel?.trim(), ...period, reason: input.reason.trim() } });
      await tx.auditLog.create({ data: { tenantId: actor.tenantId, actorUserId: actor.userId, action: 'position.reporting.create', resourceType: 'position_reporting', resourceId: relation.id, summary: JSON.stringify(relation) } });
      return relation;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }

  async createOverride(actor: ActorContext, sourceAssignmentId: string, input: ReportingOverrideDto) {
    this.authorize(actor, 'employees.update');
    const period = this.period(input);
    if (input.type === 'SOLID' && input.mode !== 'REPLACE') throw new BadRequestException('A personal solid line must replace the default line');
    return this.prisma.$transaction(async tx => {
      const assignment = await tx.employmentAssignment.findFirst({ where: { tenantId: actor.tenantId, id: sourceAssignmentId, cancelledAt: null, employee: { status: { notIn: ['SEPARATED', 'CANCELLED'] } } } });
      if (!assignment) throw new NotFoundException('Assignment not found');
      if (period.validFrom < assignment.validFrom || (assignment.validTo && (!period.validTo || period.validTo > assignment.validTo))) throw new BadRequestException('Override period must be contained in the source assignment period');
      if (assignment.positionId === input.targetPositionId) throw new BadRequestException('A holder cannot report to their own position');
      await this.ledger.assertDefinitionRange(tx, actor.tenantId, assignment.positionId, period.validFrom, period.validTo);
      await this.ledger.assertDefinitionRange(tx, actor.tenantId, input.targetPositionId, period.validFrom, period.validTo);
      if (input.type === 'SOLID') {
        const [defaults, personal] = await Promise.all([
          tx.positionReportingRelation.findMany({ where: { tenantId: actor.tenantId, type: 'SOLID', cancelledAt: null, sourcePositionId: { not: assignment.positionId }, ...overlaps(period.validFrom, period.validTo) } }),
          tx.assignmentReportingOverride.findMany({ where: { tenantId: actor.tenantId, type: 'SOLID', cancelledAt: null, sourceAssignmentId: { not: assignment.id }, ...overlaps(period.validFrom, period.validTo) }, include: { sourceAssignment: { select: { positionId: true } } } }),
        ]);
        const edges = [...defaults, ...personal.map(item => ({ ...item, sourcePositionId: item.sourceAssignment.positionId }))];
        if (createsTimedCycle(edges, { ...period, sourcePositionId: assignment.positionId, targetPositionId: input.targetPositionId })) throw new ConflictException('Personal solid reporting would form a time-overlapping cycle');
      }
      const override = await tx.assignmentReportingOverride.create({ data: { tenantId: actor.tenantId, sourceAssignmentId, targetPositionId: input.targetPositionId, type: input.type, mode: input.mode, contextLabel: input.contextLabel?.trim(), ...period, reason: input.reason.trim() } });
      await tx.auditLog.create({ data: { tenantId: actor.tenantId, actorUserId: actor.userId, action: 'assignment.reporting.create', resourceType: 'assignment_reporting', resourceId: override.id, summary: JSON.stringify(override) } });
      return override;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }

  async end(actor: ActorContext, kind: 'relation' | 'override', id: string) {
    this.authorize(actor, kind === 'relation' ? 'organization.update' : 'employees.update');
    return this.prisma.$transaction(async tx => {
      const current = kind === 'relation'
        ? await tx.positionReportingRelation.findFirst({ where: { tenantId: actor.tenantId, id } })
        : await tx.assignmentReportingOverride.findFirst({ where: { tenantId: actor.tenantId, id } });
      if (!current) throw new NotFoundException('Reporting record not found');
      const now = new Date();
      if (current.cancelledAt || (current.validTo && current.validTo <= now)) throw new ConflictException('Reporting record has already ended');
      const data = current.validFrom >= now ? { cancelledAt: now } : { validTo: now };
      const updated = kind === 'relation' ? await tx.positionReportingRelation.update({ where: { id }, data }) : await tx.assignmentReportingOverride.update({ where: { id }, data });
      await tx.auditLog.create({ data: { tenantId: actor.tenantId, actorUserId: actor.userId, action: `reporting.${kind}.end`, resourceType: 'reporting', resourceId: id, summary: JSON.stringify({ before: current, after: updated }) } });
      return updated;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }

  async forAssignment(tx: Prisma.TransactionClient, tenantId: string, assignmentId: string, positionId: string, at: Date, department?: { orgUnitId: string; employeeId: string }) {
    const [defaults, overrides] = await Promise.all([
      tx.positionReportingRelation.findMany({ where: { tenantId, sourcePositionId: positionId, cancelledAt: null, ...effectiveAt(at) } }),
      tx.assignmentReportingOverride.findMany({ where: { tenantId, sourceAssignmentId: assignmentId, cancelledAt: null, ...effectiveAt(at) } }),
    ]);
    const resolved = resolveReporting(defaults, overrides);
    const lines = await Promise.all(resolved.map(async line => {
      const position = await this.ledger.snapshot(tx, tenantId, line.targetPositionId, at);
      const holders = await tx.employmentAssignment.findMany({ where: { tenantId, positionId: line.targetPositionId, cancelledAt: null, ...effectiveAt(at) }, select: { employeeId: true, employee: { select: { id: true, fullName: true } } } });
      const statuses = await tx.employeeStatusPeriod.findMany({ where: { tenantId, employeeId: { in: holders.map(item => item.employeeId) }, ...effectiveAt(at) } });
      const statusAt = new Map(statuses.map(item => [item.employeeId, item.status]));
      const eligible = holders.filter(item => ['ACTIVE', 'SUSPENDED', 'PENDING_EXIT'].includes(statusAt.get(item.employeeId) ?? '')).map(item => ({ ...item.employee, status: statusAt.get(item.employeeId)! }));
      return { type: line.type, source: line.source, contextLabel: line.contextLabel ?? null, targetPositionId: position.id, targetPositionTitle: position.title, holders: [...new Map(eligible.map(item => [item.id, item])).values()] };
    }));
    if (!department || resolved.some(line => line.type === 'SOLID')) return lines;
    const inherited = await this.departmentSupervisor(tx, tenantId, department.orgUnitId, positionId, department.employeeId, at);
    return inherited ? [...lines, inherited] : lines;
  }

  private async departmentSupervisor(tx: Prisma.TransactionClient, tenantId: string, orgUnitId: string, sourcePositionId: string, employeeId: string, at: Date) {
    const bindings = await tx.orgLeadershipBinding.findMany({
      where: { tenantId, orgUnitId, kind: { in: ['ACTING', 'PRIMARY'] }, cancelledAt: null, ...effectiveAt(at) },
    });
    // Leadership posts keep their own configured reporting line.
    if (bindings.some(binding => binding.positionId === sourcePositionId)) return null;
    for (const kind of ['ACTING', 'PRIMARY'] as const) {
      const binding = bindings.find(row => row.kind === kind);
      if (!binding) continue;
      const position = await tx.positionVersion.findFirst({
        where: { tenantId, positionId: binding.positionId, active: true, ...effectiveAt(at) },
        select: { title: true },
      });
      if (!position) continue;
      const assignments = await tx.employmentAssignment.findMany({
        where: { tenantId, positionId: binding.positionId, employeeId: { not: employeeId },
          ...(binding.selection === 'PRIMARY_HOLDER' ? { kind: 'PRIMARY' as const } : {}),
          cancelledAt: null, ...effectiveAt(at) },
        select: { employee: { select: { id: true, fullName: true } } },
      });
      const holders = [...new Map(assignments.map(row => [row.employee.id, row.employee])).values()];
      const statuses = await tx.employeeStatusPeriod.findMany({
        where: { tenantId, employeeId: { in: holders.map(holder => holder.id) }, status: { in: ['ACTIVE', 'PENDING_EXIT'] }, ...effectiveAt(at) },
      });
      const byEmployee = new Map(statuses.map(row => [row.employeeId, row.status]));
      const eligible = holders.flatMap(holder => {
        const status = byEmployee.get(holder.id);
        return status ? [{ ...holder, status }] : [];
      });
      if (eligible.length !== 1) continue;
      return { type: 'SOLID' as const, source: 'DEPARTMENT' as const, contextLabel: null,
        targetPositionId: binding.positionId, targetPositionTitle: position.title, holders: eligible };
    }
    return null;
  }
}
