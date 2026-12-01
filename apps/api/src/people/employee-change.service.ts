import { BadRequestException, ConflictException, ForbiddenException, Injectable } from '@nestjs/common';
import { BusinessType, Prisma } from '@northstar/database';
import { ActorContext } from '../auth/auth.types';
import { rolesForPermission } from '../platform/authorization-policy';
import { EmployeeChangeExecutionService } from '../platform/employee-change-execution.service';
import { PrismaService } from '../prisma.service';
import { WorkflowService } from '../workflows/workflow.service';
import { CreateEmployeeChangeDto } from './employee-change.dto';

@Injectable()
export class EmployeeChangeService {
  constructor(private readonly prisma: PrismaService, private readonly workflows: WorkflowService, private readonly execution: EmployeeChangeExecutionService) {}

  private allowedTypes(actor: ActorContext): ('TRANSFER' | 'SEPARATION')[] {
    return (['TRANSFER', 'SEPARATION'] as const).filter(type => rolesForPermission(actor.roles, type === 'TRANSFER' ? 'employees.transfer' : 'employees.separate').some(role => role.dataScope === 'TENANT'));
  }

  async list(actor: ActorContext) {
    const types = this.allowedTypes(actor);
    if (!types.length) throw new ForbiddenException('A tenant-wide employee transfer or separation grant is required');
    const changes = await this.prisma.employeeChange.findMany({ where: { tenantId: actor.tenantId, type: { in: types }, workflowId: { not: null } }, include: { employee: { select: { employeeNo: true, fullName: true } } }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }] });
    const workflows = await this.prisma.workflowInstance.findMany({ where: { tenantId: actor.tenantId, id: { in: changes.flatMap(change => change.workflowId ? [change.workflowId] : []) } }, select: { id: true, status: true, submittedAt: true } });
    const byId = new Map(workflows.map(workflow => [workflow.id, workflow]));
    return changes.map(change => ({ ...change, workflow: change.workflowId ? byId.get(change.workflowId) ?? null : null }));
  }

  async create(actor: ActorContext, employeeId: string, input: CreateEmployeeChangeDto) {
    if (!this.allowedTypes(actor).includes(input.type)) throw new ForbiddenException('This action requires its own tenant-wide employee maintenance grant');
    if (input.type === 'SEPARATION' && [input.targetPositionId, input.workloadFte, input.hcUnits].some(value => value !== undefined)) throw new BadRequestException('Separation cannot include transfer fields');
    if (input.type === 'TRANSFER' && input.separationType !== undefined) throw new BadRequestException('Transfer cannot include a separation type');
    return this.prisma.$transaction(async tx => {
      const pending = await tx.employeeChange.findFirst({ where: { tenantId: actor.tenantId, employeeId, workflowId: { not: null }, after: { path: ['status'], equals: 'PENDING' } }, select: { id: true } });
      if (pending) throw new ConflictException('Employee already has a pending employment change request');
      const context = await this.execution.prepareInTransaction(tx, actor, employeeId, input);
      const request = { ...input, reason: input.reason.trim(), status: 'PENDING' };
      const change = await tx.employeeChange.create({ data: { tenantId: actor.tenantId, employeeId, actorUserId: actor.userId, type: input.type, separationType: input.separationType, effectiveOn: context.now, reason: request.reason, before: context.baseline, after: request } });
      const workflow = await this.workflows.startInTransaction(tx, actor, input.type === 'TRANSFER' ? BusinessType.EMPLOYEE_TRANSFER : BusinessType.EMPLOYEE_SEPARATION, change.id);
      const linked = await tx.employeeChange.update({ where: { id: change.id }, data: { workflowId: workflow.id } });
      await tx.auditLog.create({ data: { tenantId: actor.tenantId, actorUserId: actor.userId, action: 'employee.change.submit', resourceType: 'employee_change', resourceId: change.id, summary: JSON.stringify({ employeeId, before: context.baseline, request, workflowId: workflow.id }) } });
      return { ...change, ...linked, workflow };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable }).catch(error => {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2034') throw new ConflictException('Employee employment changed concurrently; refresh and submit again');
      throw error;
    });
  }
}
