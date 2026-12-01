import { assertNotBlacklisted } from '../platform/blacklist-policy';
import { assertProjectAllocationCapacity } from '../platform/project-allocation-policy';
import { organizationReadScope, requireOrganizationPermission, tenantOrganizationRead } from '../platform/organization-access.service';
import { EmployeeChangeExecutionService } from '../platform/employee-change-execution.service';
import { employeeMutationAudit, employeeWorkProfile } from '../platform/employee-work-profile';
import { Optional, BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@northstar/database';
import { ActorContext } from '../auth/auth.types';
import { rolesForPermission } from '../platform/authorization-policy';
import { effectiveAt, fteUnits, PositionLedgerService } from '../platform/position-ledger.service';
import { PrismaService } from '../prisma.service';
import { CreateAssignmentDto, CreateJobDto, CreatePositionRoleMappingDto, EffectivePeriodDto, TransferEmployeeDto } from './employment.dto';
import { PositionReportingService } from './position-reporting.service';

@Injectable()
export class EmploymentService {
  constructor(private readonly prisma: PrismaService, private readonly ledger: PositionLedgerService, private readonly reporting: PositionReportingService, @Optional() private readonly changes?: EmployeeChangeExecutionService) {}

  private requireTenantGrant(actor: ActorContext, permission: string) {
    if (!rolesForPermission(actor.roles, permission).some(role => role.dataScope === 'TENANT')) {
      throw new ForbiddenException('This employment maintenance operation requires a tenant-wide grant for this action');
    }
  }

  private period(input: EffectivePeriodDto) {
    const validFrom = new Date(input.validFrom);
    const validTo = input.validTo ? new Date(input.validTo) : null;
    if (validTo && validTo <= validFrom) throw new BadRequestException('validTo must be after validFrom');
    return { validFrom, validTo };
  }

  private overlap(validFrom: Date, validTo: Date | null) {
    return { ...(validTo ? { validFrom: { lt: validTo } } : {}), OR: [{ validTo: null }, { validTo: { gt: validFrom } }] };
  }

  async listJobs(actor: ActorContext, at=new Date()) {
    requireOrganizationPermission(actor);
    return this.prisma.$transaction(async tx=>{
      let visible: Set<string> | undefined;
      if(!tenantOrganizationRead(actor)) {
        const units=await tx.orgUnitVersion.findMany({where:{tenantId:actor.tenantId,active:true,recordedTo:null,...effectiveAt(at)},select:{orgUnitId:true,parentOrgUnitId:true}});
        const allowed=organizationReadScope(actor,units.map(u=>({id:u.orgUnitId,parentId:u.parentOrgUnitId})));
        const positions=await tx.positionVersion.findMany({where:{tenantId:actor.tenantId,active:true,...effectiveAt(at)},select:{orgUnitId:true,jobId:true}});
        visible=new Set(positions.filter(p=>allowed.has(p.orgUnitId)&&p.jobId).map(p=>p.jobId!));
      }
      const jobs = await tx.job.findMany({ where: { tenantId:actor.tenantId,...(visible?{id:{in:[...visible]}}:{}) }, include: { versions: { where: effectiveAt(at) } }, orderBy: { code: 'asc' } });
      return jobs.filter(job => job.versions.length&&(!visible||visible.has(job.id))).map(({ versions, ...job }) => ({ ...job, title: versions[0].title, description: versions[0].description, active: versions[0].active, versionId: versions[0].id }));
    },{isolationLevel:Prisma.TransactionIsolationLevel.RepeatableRead});
  }

  async createJob(actor: ActorContext, input: CreateJobDto) {
    this.requireTenantGrant(actor, 'organization.create');
    return this.prisma.$transaction(async tx => {
      const job = await tx.job.create({ data: { tenantId: actor.tenantId, code: input.code.trim(), title: input.title.trim(), description: input.description?.trim() } });
      await tx.jobVersion.create({ data: { tenantId: actor.tenantId, jobId: job.id, title: job.title, description: job.description, validFrom: new Date(), reason: 'Job creation' } });
      await tx.auditLog.create({ data: { tenantId: actor.tenantId, actorUserId: actor.userId, action: 'job.create', resourceType: 'job', resourceId: job.id, summary: `Created job ${job.code}` } });
      return job;
    });
  }

  async listAssignments(actor: ActorContext, employeeId: string) {
    this.requireTenantGrant(actor, 'employees.update');
    const employee = await this.prisma.employee.findFirst({ where: { tenantId: actor.tenantId, id: employeeId }, select: { id: true } });
    if (!employee) throw new NotFoundException('Employee not found');
    return this.prisma.employmentAssignment.findMany({ where: { tenantId: actor.tenantId, employeeId }, orderBy: { validFrom: 'desc' } });
  }

  async createAssignment(actor: ActorContext, employeeId: string, input: CreateAssignmentDto) {
    this.requireTenantGrant(actor, 'employees.update');
    const { validFrom, validTo } = this.period(input);
    return this.prisma.$transaction(async tx => {
      const employee = await tx.employee.findFirst({ where: { id: employeeId, tenantId: actor.tenantId } });
      const position = await tx.position.findFirst({ where: { id: input.positionId, tenantId: actor.tenantId, orgUnit: { active: true } } });
      if (!employee || !position) throw new NotFoundException('Active employee/position context not found');
      if (employee.userId === actor.userId) throw new ForbiddenException('Another authorized HR must maintain your assignments');
      if (['SEPARATED', 'CANCELLED'].includes(employee.status)) throw new ConflictException('Ended or cancelled employment cannot receive assignments');
      if (input.kind === 'PRIMARY' && employee.positionId !== position.id) throw new ConflictException('Use a coordinated employee transfer for organization changes');
      const currentPosition = await this.ledger.snapshot(tx, actor.tenantId, position.id, validFrom);
      if (!currentPosition.active || !currentPosition.orgUnit.active) throw new ConflictException('Position and organization must be effective');
      // Cross-position primary transfers require the coordinated transfer workflow,
      // rather than silently desynchronizing HC, attendance and employee projections.
      if (input.kind === 'PRIMARY' && (employee.positionId !== position.id || employee.orgUnitId !== currentPosition.orgUnitId)) {
        throw new ConflictException('Primary assignment must match the employee profile; use a coordinated employee transfer for organization changes');
      }
      const overlapping = await tx.employmentAssignment.findMany({
        where: { tenantId: actor.tenantId, employeeId, cancelledAt: null, ...this.overlap(validFrom, validTo) },
      });
      if (overlapping.some(existing => existing.positionId === position.id || (input.kind === 'PRIMARY' && existing.kind === 'PRIMARY'))) {
        throw new ConflictException('Overlapping primary or duplicate position assignment');
      }
      const workloadFte = input.workloadFte ?? 1;
      const hcUnits = input.hcUnits ?? (input.kind === 'PRIMARY' ? 1 : 0);
      await this.ledger.assertAvailable(tx, actor.tenantId, position.id, { validFrom, validTo, hc: hcUnits, fteUnits: fteUnits(workloadFte), holders: 1 }, validFrom, validTo, { excludeLegacyEmployeeId: employeeId });
      const assignment = await tx.employmentAssignment.create({ data: { tenantId: actor.tenantId, employeeId, positionId: position.id, kind: input.kind, validFrom, validTo, workloadFte, hcUnits, reason: input.reason.trim() } });
      if (input.kind === 'PRIMARY') await assertProjectAllocationCapacity(tx, actor.tenantId, employeeId, validFrom, validTo);
      if (employee.status === 'PRE_ONBOARDING') await tx.positionReservation.create({ data: { tenantId: actor.tenantId, positionId: position.id, employeeId, plannedAssignmentId: assignment.id, reservedHc: hcUnits, reservedFte: workloadFte, validFrom, validTo, reason: 'Reserved for pre-onboarding assignment' } });
      await tx.auditLog.create({ data: { tenantId: actor.tenantId, actorUserId: actor.userId, action: 'assignment.create', resourceType: 'employment_assignment', resourceId: assignment.id, summary: JSON.stringify(assignment) } });
      return assignment;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }

  async listPositionRoles(actor: ActorContext, positionId: string) {
    this.requireTenantGrant(actor, 'rbac.position_templates.manage');
    return this.prisma.positionRoleMapping.findMany({ where: { tenantId: actor.tenantId, positionId }, include: { role: { select: { code: true, name: true, dataScope: true } } }, orderBy: { validFrom: 'desc' } });
  }

  async createPositionRole(actor: ActorContext, positionId: string, input: CreatePositionRoleMappingDto) {
    this.requireTenantGrant(actor, 'rbac.position_templates.manage');
    const { validFrom, validTo } = this.period(input);
    return this.prisma.$transaction(async tx => {
      const position = await tx.position.findFirst({ where: { id: positionId, tenantId: actor.tenantId } });
      const role = await tx.role.findFirst({ where: { id: input.roleId, tenantId: actor.tenantId }, include: { permissions: true } });
      if (!position || !role) throw new NotFoundException('Position or role not found');
      if (role.active === false) throw new BadRequestException('Inactive roles cannot be assigned to positions');
      if (!['SELF', 'ORG_SUBTREE'].includes(role.dataScope) || role.permissions.some(({ permissionCode }) => permissionCode.startsWith('rbac.') || permissionCode === 'workflows.templates.manage')) {
        throw new BadRequestException('Position templates support self/subtree roles without security administration permissions');
      }
      await this.ledger.assertDefinitionRange(tx, actor.tenantId, positionId, validFrom, validTo);
      if (await tx.positionRoleMapping.count({ where: { tenantId: actor.tenantId, positionId, roleId: role.id, cancelledAt: null, ...this.overlap(validFrom, validTo) } })) {
        throw new ConflictException('Position-role mapping periods overlap');
      }
      const mapping = await tx.positionRoleMapping.create({ data: { tenantId: actor.tenantId, positionId, roleId: role.id, assignmentKinds: input.assignmentKinds ?? ['PRIMARY'], validFrom, validTo, reason: input.reason.trim() } });
      await tx.auditLog.create({ data: { tenantId: actor.tenantId, actorUserId: actor.userId, action: 'position.role.map', resourceType: 'position_role_mapping', resourceId: mapping.id, summary: JSON.stringify(mapping) } });
      return mapping;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }

  async endSource(actor: ActorContext, kind: 'assignment' | 'mapping', id: string) {
    this.requireTenantGrant(actor, kind === 'assignment' ? 'employees.update' : 'rbac.position_templates.manage');
    return this.prisma.$transaction(async tx => {
      const source = kind === 'assignment'
        ? await tx.employmentAssignment.findFirst({ where: { tenantId: actor.tenantId, id } })
        : await tx.positionRoleMapping.findFirst({ where: { tenantId: actor.tenantId, id } });
      if (!source) throw new NotFoundException('Assignment or mapping not found');
      const now = new Date();
      if (source.cancelledAt || (source.validTo && source.validTo <= now)) throw new ConflictException('Source has already ended');
      if (kind === 'assignment' && 'employeeId' in source && source.kind === 'PRIMARY') {
        const employee = await tx.employee.findFirst({ where: { tenantId: actor.tenantId, id: source.employeeId, status: { in: ['ACTIVE', 'SUSPENDED', 'PENDING_EXIT'] } }, select: { id: true } });
        if (employee) throw new ConflictException('An employed primary assignment must end through coordinated transfer or separation');
      }
      const data = source.validFrom >= now ? { cancelledAt: now } : { validTo: now };
      const ended = kind === 'assignment'
        ? await tx.employmentAssignment.update({ where: { id }, data })
        : await tx.positionRoleMapping.update({ where: { id }, data });
      if (kind === 'assignment') {
        await tx.positionReservation.updateMany({ where: { tenantId: actor.tenantId, plannedAssignmentId: id, status: 'RESERVED' }, data: { status: 'RELEASED', endedAt: now } });
        await tx.assignmentReportingOverride.updateMany({ where: { tenantId: actor.tenantId, sourceAssignmentId: id, cancelledAt: null, validFrom: { gte: now } }, data: { cancelledAt: now } });
        await tx.assignmentReportingOverride.updateMany({ where: { tenantId: actor.tenantId, sourceAssignmentId: id, cancelledAt: null, validFrom: { lt: now }, OR: [{ validTo: null }, { validTo: { gt: now } }] }, data: { validTo: now } });
      }
      await tx.auditLog.create({ data: { tenantId: actor.tenantId, actorUserId: actor.userId, action: `${kind}.end`, resourceType: kind, resourceId: id, summary: JSON.stringify({ before: source, after: ended }) } });
      return ended;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }

  async confirmArrival(actor: ActorContext, employeeId: string) {
    this.requireTenantGrant(actor, 'employees.update');
    return this.prisma.$transaction(async tx => {
      const employee = await tx.employee.findFirst({ where: { tenantId: actor.tenantId, id: employeeId, status: 'PRE_ONBOARDING' } });
      if (!employee) throw new ConflictException('Employee is not awaiting arrival');
      if (employee.userId === actor.userId) throw new ForbiddenException('Another authorized HR must confirm your arrival');
      await assertNotBlacklisted(tx, actor.tenantId, employee.email, employee.phone);
      const now = new Date();
      const assignments = await tx.employmentAssignment.findMany({ where: { tenantId: actor.tenantId, employeeId, cancelledAt: null, OR: [{ validTo: null }, { validTo: { gt: now } }] }, orderBy: { validFrom: 'asc' } });
      const primary = assignments.find(item => item.kind === 'PRIMARY');
      if (!primary) throw new ConflictException('An approved primary assignment is required before arrival');
      const reservations = await tx.positionReservation.findMany({ where: { tenantId: actor.tenantId, employeeId, status: 'RESERVED' } });
      if (reservations.some(item => !item.plannedAssignmentId || !assignments.some(assignment => assignment.id === item.plannedAssignmentId))) throw new ConflictException('Onboarding reservation requires assignment reconciliation');
      const reservationIds = reservations.map(item => item.id);
      for (const assignment of assignments) {
        const from = assignment.id === primary.id || assignment.validFrom < now ? now : assignment.validFrom;
        await this.ledger.assertAvailable(tx, actor.tenantId, assignment.positionId, { validFrom: from, validTo: assignment.validTo, hc: assignment.hcUnits, fteUnits: fteUnits(assignment.workloadFte), holders: 1 }, from, assignment.validTo, { excludeReservationIds: reservationIds, excludeLegacyEmployeeId: employeeId });
        await tx.employmentAssignment.update({ where: { id: assignment.id }, data: { validFrom: from } });
        await tx.assignmentReportingOverride.updateMany({ where: { tenantId: actor.tenantId, sourceAssignmentId: assignment.id, cancelledAt: null, validTo: { lte: from } }, data: { cancelledAt: now } });
        await tx.assignmentReportingOverride.updateMany({ where: { tenantId: actor.tenantId, sourceAssignmentId: assignment.id, cancelledAt: null, validFrom: { lt: from } }, data: { validFrom: from } });
      }
      for (const reservation of reservations) await tx.positionReservation.update({ where: { id: reservation.id }, data: { status: 'CONVERTED', endedAt: now, convertedAssignmentId: reservation.plannedAssignmentId } });
      await assertProjectAllocationCapacity(tx, actor.tenantId, employeeId, now, null);
      const position = await this.ledger.snapshot(tx, actor.tenantId, primary.positionId, now);
      const arrived = await tx.employee.update({ where: { id: employee.id }, data: { status: 'ACTIVE', hireDate: now, positionId: position.id, orgUnitId: position.orgUnitId } });
      await tx.auditLog.create({ data: { tenantId: actor.tenantId, actorUserId: actor.userId, action: 'employee.arrival.confirm', resourceType: 'employee', resourceId: employeeId, summary: JSON.stringify({ before: employeeMutationAudit(employee), after: employeeMutationAudit(arrived), convertedReservationIds: reservationIds, assignmentIds: assignments.map(item => item.id) }) } });
      return employeeWorkProfile(arrived);
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }

  async transfer(actor: ActorContext, employeeId: string, input: TransferEmployeeDto) {
    this.requireTenantGrant(actor, 'employees.transfer');
    const changes = this.changes ?? new EmployeeChangeExecutionService(this.ledger);
    return this.prisma.$transaction(tx => changes.transferInTransaction(tx, actor, employeeId, input), { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }

  async selfEmployment(actor: ActorContext, asOf?: Date) {
    const at = asOf ?? new Date();
    return this.prisma.$transaction(async tx => {
      const employee = await tx.employee.findFirst({ where: { tenantId: actor.tenantId, userId: actor.userId }, select: { id: true, employeeNo: true, fullName: true, status: true, orgUnitId: true, positionId: true, position: { include: { job: true } }, supervisor: { select: { displayName: true } } } });
      if (!employee) return { employee: null, assignments: [], organizationPath: [], asOf: at.toISOString(), organizationPathUsesCurrentMaster: false };
      const records = await tx.employmentAssignment.findMany({ where: { tenantId: actor.tenantId, employeeId: employee.id, cancelledAt: null, ...effectiveAt(at) }, orderBy: { kind: 'asc' } });
      const assignments = await Promise.all(records.map(async assignment => {
        let position: Awaited<ReturnType<PositionLedgerService['snapshot']>> | null = null;
        try { position = await this.ledger.snapshot(tx, actor.tenantId, assignment.positionId, at); }
        catch (error) { if (!(error instanceof NotFoundException)) throw error; }
        const reporting = position ? await this.reporting.forAssignment(tx, actor.tenantId, assignment.id, position.id, at, assignment.kind === 'PRIMARY' ? { orgUnitId: position.orgUnitId, employeeId: employee.id } : undefined) : [];
        return { ...assignment, workloadFte: Number(assignment.workloadFte), position, positionHistoryAvailable: !!position, reporting };
      }));
      const orgVersions = await tx.orgUnitVersion.findMany({ where: { tenantId: actor.tenantId, recordedTo: null, ...effectiveAt(at) }, include: { orgUnit: { select: { code: true } } } });
      const units = orgVersions.map(v => ({ id: v.orgUnitId, parentId: v.parentOrgUnitId, code: v.orgUnit.code, name: v.name, type: v.type, active: v.active }));
      const byId = new Map(units.map(unit => [unit.id, unit]));
      const path: typeof units = [];
      const visited = new Set<string>();
      const orgId = assignments.find(item => item.kind === 'PRIMARY')?.position?.orgUnitId ?? (asOf ? null : employee.orgUnitId);
      let unit = orgId ? byId.get(orgId) : undefined;
      while (unit && !visited.has(unit.id)) { visited.add(unit.id); path.unshift(unit); unit = unit.parentId ? byId.get(unit.parentId) : undefined; }
      const primary = assignments.find(item => item.kind === 'PRIMARY');
      const solid = primary?.reporting.find(line => line.type === 'SOLID');
      const supervisor = solid ? (solid.holders.length === 1 ? { displayName: solid.holders[0].fullName } : null)
        : asOf ? null : employee.supervisor;
      const historicalStatus = await tx.employeeStatusPeriod.findFirst({ where: { tenantId: actor.tenantId, employeeId: employee.id, ...effectiveAt(at) } });
      return { employee: { ...employee, supervisor, status: historicalStatus?.status ?? null }, assignments, organizationPath: path.map((unit, index) => ({ ...unit, level: index + 1 })), asOf: at.toISOString(), profileIsCurrent: true, organizationPathUsesCurrentMaster: false, totalWorkloadFte: assignments.reduce((sum, item) => sum + fteUnits(item.workloadFte), 0) / 1000 };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
  }
}
