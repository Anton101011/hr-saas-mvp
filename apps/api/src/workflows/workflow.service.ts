import { applyAttendanceDecision } from '../attendance/attendance-effects';
import { EmployeeChangeExecutionService } from '../platform/employee-change-execution.service';
import { Optional, BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { BusinessType, HCRequestStatus, Prisma, TaskStatus, WorkflowActionType, WorkflowStatus } from '@northstar/database';
import { ActorContext } from '../auth/auth.types';
import { PrismaService } from '../prisma.service';
import { WorkflowDecisionInput, WorkflowTemplateInput } from './workflow.dto';
import { eligibleApprovers, mappingAllowsAssignment, organizationScopeAllows, rolesForPermission } from '../platform/authorization-policy';
import { effectiveAt, PositionLedgerService } from '../platform/position-ledger.service';
import { EmployeeScopeService } from '../platform/employee-scope.service';
import { writeLocalizedNotifications } from '../notifications/notification-writer';
import { createLearningReminderPlans } from '../learning/learning-reminders';
import { applyApprovedSalaryChange } from '../payroll/br/salary-apply';

const businessPermissions: Record<BusinessType, string> = {
  HC_REQUEST: 'hc.approve', LEAVE_REQUEST: 'leave.approve', ATTENDANCE_CORRECTION: 'attendance.approve_correction',
  EMPLOYEE_TRANSFER: 'employees.transfer', EMPLOYEE_SEPARATION: 'employees.separate', SALARY_CHANGE: 'payroll.salary_change',
  LEARNING_NOMINATION: 'learning.assign',
};

@Injectable()
export class WorkflowService {
  constructor(private readonly prisma: PrismaService, private readonly ledger: PositionLedgerService, @Optional() private readonly changes?: EmployeeChangeExecutionService, @Optional() private readonly employeeScopes?: EmployeeScopeService) {}

  listTemplates(tenantId: string, businessType?: BusinessType) {
    return this.prisma.workflowTemplate.findMany({
      where: { tenantId, active: true, ...(businessType ? { businessType } : {}) },
      include: { steps: { orderBy: { stepOrder: 'asc' } } },
      orderBy: [{ businessType: 'asc' }, { version: 'desc' }],
    });
  }

  async upsertTemplate(actor: ActorContext, input: WorkflowTemplateInput) {
    const orders = input.steps.map(({ stepOrder }) => stepOrder).sort((a, b) => a - b);
    if (orders.some((order, index) => order !== index + 1)) throw new BadRequestException('Workflow step orders must be contiguous from 1');
    for (const step of input.steps) {
      if ([step.approverRoleId, step.approverUserId, step.approverOrgLeader].filter(Boolean).length !== 1) {
        throw new BadRequestException('Each workflow step must specify exactly one approver role, user, or organization leader');
      }
    }
    const roleIds = [...new Set(input.steps.flatMap(({ approverRoleId }) => approverRoleId ? [approverRoleId] : []))];
    const ccUserIds = [...new Set(input.ccUserIds ?? [])], ccRoleIds = [...new Set(input.ccRoleIds ?? [])];
    const userIds = [...new Set([...input.steps.flatMap(({ approverUserId }) => approverUserId ? [approverUserId] : []), ...ccUserIds])];
    const [roles, users] = await Promise.all([
      this.prisma.role.findMany({ where: { tenantId: actor.tenantId, active: true, id: { in: roleIds }, permissions: { some: { permissionCode: businessPermissions[input.businessType] } } }, select: { id: true } }),
      this.prisma.user.findMany({ where: { tenantId: actor.tenantId, id: { in: userIds }, status: 'ACTIVE', OR: [{ employee: null }, { employee: { status: { notIn: ['SUSPENDED', 'SEPARATED', 'CANCELLED'] } } }] }, select: { id: true } }),
    ]);
    if (roles.length !== roleIds.length || users.length !== userIds.length) throw new BadRequestException('Approvers must be active in this tenant, and approver roles must grant this business approval action');
    if (ccRoleIds.length && (await this.prisma.role.count({ where: { tenantId: actor.tenantId, active: true, id: { in: ccRoleIds }, dataScope: { not: 'SELF' } } })) !== ccRoleIds.length) throw new BadRequestException('Copied roles must be active and cover an organization');

    return this.prisma.$transaction(async (tx) => {
      const previous = await tx.workflowTemplate.findFirst({
        where: { tenantId: actor.tenantId, businessType: input.businessType },
        orderBy: { version: 'desc' },
        select: { version: true },
      });
      if (input.expectedVersion !== undefined && input.expectedVersion !== (previous?.version ?? 0)) throw new ConflictException('Workflow has changed; reload the current version before publishing');
      await tx.workflowTemplate.updateMany({ where: { tenantId: actor.tenantId, businessType: input.businessType, active: true }, data: { active: false } });
      const template = await tx.workflowTemplate.create({
        data: {
          tenantId: actor.tenantId,
          businessType: input.businessType,
          name: input.name.trim(),
          version: (previous?.version ?? 0) + 1,
          ccUserIds,
          ccRoleIds,
          ccSupervisor: input.ccSupervisor ?? false,
          steps: { create: input.steps.map(({ stepOrder, approverRoleId, approverUserId, approverOrgLeader, name }) => ({ stepOrder, approverRoleId, approverUserId, approverOrgLeader: approverOrgLeader ?? false, name: name?.trim() || '审批' })) },
        },
        include: { steps: { orderBy: { stepOrder: 'asc' } } },
      });
      await tx.auditLog.create({
        data: {
          tenantId: actor.tenantId,
          actorUserId: actor.userId,
          action: 'workflow.template.publish',
          resourceType: 'workflow_template',
          resourceId: template.id,
          summary: `Published ${input.businessType} workflow v${template.version}`,
        },
      });
      return template;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }

  listInstances(actor: ActorContext, query: { status?: WorkflowStatus; businessType?: BusinessType }) {
    return this.prisma.workflowInstance.findMany({
      where: { tenantId: actor.tenantId, ...this.instanceScope(actor), ...(query.status ? { status: query.status } : {}), ...(query.businessType ? { businessType: query.businessType } : {}) },
      orderBy: { submittedAt: 'desc' },
    });
  }

  /** The actor's own requests, newest first: every account may follow what it asked for. */
  listMine(actor: ActorContext) {
    return this.prisma.workflowInstance.findMany({ where: { tenantId: actor.tenantId, requesterUserId: actor.userId }, orderBy: { submittedAt: 'desc' }, take: 200 });
  }

  async getInstance(actor: ActorContext, instanceId: string) {
    const instance = await this.prisma.workflowInstance.findFirst({
      where: { id: instanceId, tenantId: actor.tenantId, ...this.instanceScope(actor) },
      include: { tasks: { orderBy: [{ stepOrder: 'asc' }, { assignedAt: 'asc' }] }, actions: { orderBy: { createdAt: 'asc' } } },
    });
    if (!instance) throw new NotFoundException('Workflow not found');
    return instance;
  }

  private instanceScope(actor: ActorContext): Prisma.WorkflowInstanceWhereInput {
    if (rolesForPermission(actor.roles, 'workflows.instances.read').some(role => role.dataScope === 'TENANT')) return {};
    return { OR: [{ requesterUserId: actor.userId }, { tasks: { some: { assigneeUserId: actor.userId } } }, { ccs: { some: { userId: actor.userId } } }] };
  }

  async listMyTasks(actor: ActorContext, status: TaskStatus = TaskStatus.PENDING) {
    await this.refreshOrganizationLeaderTasks(actor);
    return this.prisma.workflowTask.findMany({
      where: { tenantId: actor.tenantId, assigneeUserId: actor.userId, status },
      include: { instance: true },
      orderBy: { assignedAt: 'asc' },
    });
  }

  async getMyTask(actor: ActorContext, taskId: string) {
    const task = await this.prisma.workflowTask.findFirst({
      where: { tenantId: actor.tenantId, id: taskId, assigneeUserId: actor.userId },
      include: { instance: { include: { requester: { select: { displayName: true } } } } },
    });
    if (!task) throw new NotFoundException('Assigned task not found');
    if (!actor.permissionCodes.includes(businessPermissions[task.instance.businessType])) throw new ForbiddenException('Missing permission for this approval type');
    if (task.instance.businessType === BusinessType.SALARY_CHANGE) {
      return this.prisma.$transaction(async tx => {
        await this.assertSalaryChangeScope(tx, actor, task.instance.businessId);
        const step = task.instance.templateId ? await tx.workflowTemplateStep.findUnique({ where: { templateId_stepOrder: { templateId: task.instance.templateId, stepOrder: task.stepOrder } } }) : null;
        if (!step || !(await this.currentTaskAssignees(tx, actor.tenantId, task, step)).includes(actor.userId)) {
          throw new ForbiddenException('Approval assignment is no longer effective');
        }
        const employee = await this.employeeScopes!.where(actor, 'payroll.salary_change', tx);
        const business = await tx.salaryChange.findFirst({ where: { id: task.instance.businessId, tenantId: actor.tenantId, employee }, select: { oldAmount: true, newAmount: true, currency: true, effectiveOn: true, reason: true } });
        if (!business) throw new ForbiddenException('Salary change is outside the current employee scope');
        return { task, requesterName: task.instance.requester.displayName, business };
      }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
    }
    const step = task.instance.templateId ? await this.prisma.workflowTemplateStep.findUnique({ where: { templateId_stepOrder: { templateId: task.instance.templateId, stepOrder: task.stepOrder } } }) : null;
    if (!step || !(await this.resolveAssignees(this.prisma, actor.tenantId, step.approverUserId, step.approverRoleId, task.instance.requesterUserId, task.instance.businessType, task.instance.businessId, step.approverOrgLeader)).includes(actor.userId)) {
      throw new ForbiddenException('Approval assignment is no longer effective');
    }
    const where = { id: task.instance.businessId, tenantId: actor.tenantId };
    // Approval-specific projections never return an unrestricted employee record.
    let business: unknown = null;
    switch (task.instance.businessType) {
      case BusinessType.HC_REQUEST: {
        const request = await this.prisma.hCRequest.findFirst({ where, select: { requestNo: true, requestedCount: true, reason: true, neededBy: true, orgUnit: { select: { name: true } }, position: { select: { id: true } } } });
        business = request ? { ...request, position: { title: (await this.ledger.snapshot(this.prisma, actor.tenantId, request.position.id, new Date())).title } } : null;
        break;
      }
      case BusinessType.LEARNING_NOMINATION: {
        const nomination = await this.prisma.learningNomination.findFirst({ where, select: { dueDate: true, rationale: true, employee: { select: { employeeNo: true, fullName: true } }, courseVersion: { select: { title: true, version: true } } } });
        business = nomination ? { employeeNo: nomination.employee.employeeNo, employeeName: nomination.employee.fullName, courseTitle: nomination.courseVersion.title, courseVersion: nomination.courseVersion.version, dueDate: nomination.dueDate, rationale: nomination.rationale } : null;
        break;
      }
      case BusinessType.LEAVE_REQUEST: {
        const request = await this.prisma.leaveRequest.findFirst({ where, select: { startAt: true, endAt: true, reason: true, leaveTypeNameSnapshot: true, leaveType: { select: { name: true } }, attachment: { select: { mime: true, size: true } } } });
        business = request ? { startAt: request.startAt, endAt: request.endAt, reason: request.reason, leaveType: { name: request.leaveTypeNameSnapshot ?? request.leaveType.name }, attachment: request.attachment } : null;
        break;
      }
      case BusinessType.ATTENDANCE_CORRECTION:
        business = await this.prisma.attendanceCorrection.findFirst({ where, select: { requestedAt: true, workDate: true, businessTimeZone: true, reason: true } }); break;
      case BusinessType.EMPLOYEE_TRANSFER:
      case BusinessType.EMPLOYEE_SEPARATION:
        business = await this.prisma.employeeChange.findFirst({ where, select: { type: true, separationType: true, effectiveOn: true, reason: true, before: true, after: true, employee: { select: { employeeNo: true, fullName: true } } } }); break;
    }
    return { task, requesterName: task.instance.requester.displayName, business };
  }

  async startInTransaction(tx: Prisma.TransactionClient, actor: ActorContext, businessType: BusinessType, businessId: string, workflowId?: string) {
    const template = await tx.workflowTemplate.findFirst({
      where: { tenantId: actor.tenantId, businessType, active: true },
      include: { steps: { orderBy: { stepOrder: 'asc' } } },
    });
    if (!template?.steps.length) throw new BadRequestException(`No active workflow template for ${businessType}`);
    const instance = await tx.workflowInstance.create({
      data: { ...(workflowId ? { id: workflowId } : {}), tenantId: actor.tenantId, businessType, businessId, requesterUserId: actor.userId, templateId: template.id },
    });
    const firstStep = template.steps[0];
    const assignees = await this.resolveAssignees(tx, actor.tenantId, firstStep.approverUserId, firstStep.approverRoleId, actor.userId, businessType, businessId, firstStep.approverOrgLeader);
    await tx.workflowTask.createMany({ data: assignees.map((assigneeUserId) => ({ tenantId: actor.tenantId, instanceId: instance.id, stepOrder: 1, assigneeUserId })) });
    await tx.workflowAction.create({
      data: { tenantId: actor.tenantId, instanceId: instance.id, actorUserId: actor.userId, action: WorkflowActionType.SUBMITTED },
    });
    await writeLocalizedNotifications(tx, assignees.map(recipientUserId => ({ tenantId: actor.tenantId, recipientUserId, eventType: 'APPROVAL_REQUIRED', businessType, businessId })));
    const cc = await this.copyRecipients(tx, actor.tenantId, template, actor.userId, businessType, businessId);
    if (cc.length) {
      await tx.workflowCc.createMany({ data: cc.map(userId => ({ tenantId: actor.tenantId, instanceId: instance.id, userId })), skipDuplicates: true });
      await writeLocalizedNotifications(tx, cc.map(recipientUserId => ({ tenantId: actor.tenantId, recipientUserId, eventType: 'APPROVAL_CC', businessType, businessId })));
    }
    return instance;
  }

  /** Workflows copied to the actor, newest first; carbon copies grant visibility, never decisions. */
  async listMyCc(actor: ActorContext) {
    const rows = await this.prisma.workflowCc.findMany({
      where: { tenantId: actor.tenantId, userId: actor.userId },
      include: { instance: { select: { businessType: true, businessId: true, status: true, submittedAt: true, requester: { select: { displayName: true } } } } },
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
    return rows.map(({ id, instanceId, readAt, instance }) => ({ id, instanceId, businessType: instance.businessType, businessId: instance.businessId, status: instance.status, submittedAt: instance.submittedAt, requesterName: instance.requester.displayName, readAt }));
  }

  async markCcRead(actor: ActorContext, id: string) {
    const { count } = await this.prisma.workflowCc.updateMany({ where: { id, tenantId: actor.tenantId, userId: actor.userId, readAt: null }, data: { readAt: new Date() } });
    if (!count && !(await this.prisma.workflowCc.count({ where: { id, tenantId: actor.tenantId, userId: actor.userId } }))) throw new NotFoundException('Carbon copy not found');
    return { id, read: true };
  }

  async decide(actor: ActorContext, taskId: string, input: WorkflowDecisionInput) {
    const task = await this.prisma.workflowTask.findFirst({
      where: { id: taskId, tenantId: actor.tenantId, assigneeUserId: actor.userId },
      include: { instance: { include: { template: { include: { steps: true } } } } },
    });
    if (!task) throw new NotFoundException('Assigned approval task not found');
    if (task.status !== TaskStatus.PENDING) throw new ConflictException('Approval task is no longer pending');
    if (task.instance.requesterUserId === actor.userId) throw new ForbiddenException('A requester cannot approve their own workflow');
    if (task.instance.status !== WorkflowStatus.PENDING) throw new ConflictException('Workflow is no longer pending');
    const requiredBusinessPermission = businessPermissions[task.instance.businessType];
    if (requiredBusinessPermission && !actor.permissionCodes.includes(requiredBusinessPermission)) {
      throw new ForbiddenException('Missing permission for this approval type');
    }
    return this.prisma.$transaction(async (tx) => {
      const step = task.instance.template?.steps.find(item => item.stepOrder === task.stepOrder);
      if (!step) throw new ConflictException('Approval step definition is missing');
      if (task.instance.businessType === BusinessType.SALARY_CHANGE) await this.assertSalaryChangeScope(tx, actor, task.instance.businessId);
      const currentAssignees = await this.currentTaskAssignees(tx, actor.tenantId, task, step);
      if (!currentAssignees.includes(actor.userId)) throw new ForbiddenException('The assignment or role that authorized this approval is no longer effective');
      const instanceClaim = await tx.workflowInstance.updateMany({
        where: { id: task.instanceId, tenantId: actor.tenantId, status: WorkflowStatus.PENDING, currentStep: task.stepOrder },
        data: { currentStep: task.stepOrder },
      });
      if (!instanceClaim.count) throw new ConflictException('Workflow was withdrawn or its approval step changed');
      const claimed = await tx.workflowTask.updateMany({
        where: { id: task.id, tenantId: actor.tenantId, assigneeUserId: actor.userId, status: TaskStatus.PENDING },
        data: {
          status: input.decision === 'APPROVED' ? TaskStatus.APPROVED : TaskStatus.REJECTED,
          decidedAt: new Date(),
          decidedByUserId: actor.userId,
          comment: input.comment?.trim(),
        },
      });
      if (!claimed.count) throw new ConflictException('Approval task has already been decided');
      await tx.workflowAction.create({
        data: {
          tenantId: actor.tenantId,
          instanceId: task.instanceId,
          taskId: task.id,
          actorUserId: actor.userId,
          action: input.decision === 'APPROVED' ? WorkflowActionType.APPROVED : WorkflowActionType.REJECTED,
          comment: input.comment?.trim(),
        },
      });
      await tx.auditLog.create({
        data: {
          tenantId: actor.tenantId,
          actorUserId: actor.userId,
          action: `workflow.task.${input.decision.toLowerCase()}`,
          resourceType: 'workflow_task',
          resourceId: task.id,
          summary: `Recorded ${input.decision.toLowerCase()} decision for ${task.instance.businessType}`,
        },
      });

      let nextStep: { stepOrder: number; approverUserId: string | null; approverRoleId: string | null; approverOrgLeader: boolean } | null = null;
      let terminalStatus: WorkflowStatus | null = null;
      if (input.decision === 'REJECTED') {
        terminalStatus = WorkflowStatus.REJECTED;
        await tx.workflowTask.updateMany({ where: { tenantId: actor.tenantId, instanceId: task.instanceId, status: TaskStatus.PENDING }, data: { status: TaskStatus.SKIPPED } });
      } else {
        await tx.workflowTask.updateMany({
          where: { tenantId: actor.tenantId, instanceId: task.instanceId, stepOrder: task.stepOrder, status: TaskStatus.PENDING },
          data: { status: TaskStatus.SKIPPED },
        });
        nextStep = task.instance.template?.steps.filter(({ stepOrder }) => stepOrder > task.stepOrder).sort((a, b) => a.stepOrder - b.stepOrder)[0] ?? null;
        if (nextStep) {
          const assignees = await this.resolveAssignees(tx, actor.tenantId, nextStep.approverUserId, nextStep.approverRoleId, task.instance.requesterUserId, task.instance.businessType, task.instance.businessId, nextStep.approverOrgLeader);
          await tx.workflowTask.createMany({ data: assignees.map((assigneeUserId) => ({ tenantId: actor.tenantId, instanceId: task.instanceId, stepOrder: nextStep!.stepOrder, assigneeUserId })) });
          await writeLocalizedNotifications(tx, assignees.map(recipientUserId => ({ tenantId: actor.tenantId, recipientUserId, eventType: 'APPROVAL_REQUIRED', businessType: task.instance.businessType, businessId: task.instance.businessId })));
        } else {
          terminalStatus = WorkflowStatus.APPROVED;
        }
      }

      const workflow = await tx.workflowInstance.update({
        where: { id: task.instanceId },
        data: {
          currentStep: nextStep?.stepOrder ?? task.instance.currentStep,
          ...(terminalStatus ? { status: terminalStatus, completedAt: new Date() } : {}),
        },
      });
      if (terminalStatus && [BusinessType.EMPLOYEE_TRANSFER, BusinessType.EMPLOYEE_SEPARATION].includes(task.instance.businessType as 'EMPLOYEE_TRANSFER' | 'EMPLOYEE_SEPARATION')) {
        if (!this.changes) throw new ConflictException('Employee change executor is unavailable');
        await this.changes.decideInTransaction(tx, actor, task.instance.businessId, task.instanceId, terminalStatus === WorkflowStatus.APPROVED ? 'APPROVED' : 'REJECTED');
      }
      if (terminalStatus && task.instance.businessType === BusinessType.HC_REQUEST) {
        const result = await tx.hCRequest.updateMany({
          where: { id: task.instance.businessId, tenantId: actor.tenantId, workflowId: task.instanceId, status: HCRequestStatus.PENDING },
          data: { status: terminalStatus === WorkflowStatus.APPROVED ? HCRequestStatus.APPROVED : HCRequestStatus.REJECTED },
        });
        if (!result.count) throw new ConflictException('HC request is no longer awaiting approval');
      }
      if (terminalStatus && task.instance.businessType === BusinessType.LEARNING_NOMINATION) {
        const nomination = await tx.learningNomination.findFirst({ where: { tenantId: actor.tenantId, id: task.instance.businessId, workflowId: task.instanceId, status: 'PENDING' }, include: { employee: { select: { id: true, userId: true } }, courseVersion: { select: { id: true, title: true, summary: true, estimatedMinutes: true } } } });
        if (!nomination) throw new ConflictException('Learning nomination is no longer awaiting approval');
        let assignmentId: string | null = null;
        if (terminalStatus === WorkflowStatus.APPROVED) {
          const activeAssignment = await tx.learningAssignment.findFirst({ where: { tenantId: actor.tenantId, employeeId: nomination.employeeId, courseVersionId: nomination.courseVersionId, status: { in: ['ASSIGNED', 'IN_PROGRESS'] } }, select: { id: true } });
          if (!activeAssignment) {
            const summary = [nomination.courseVersion.summary, nomination.rationale].filter(Boolean).join('\n').slice(0, 2000);
            const assignment = await tx.learningAssignment.create({ data: { tenantId: actor.tenantId, employeeId: nomination.employeeId, assignedByUserId: actor.userId, courseVersionId: nomination.courseVersionId, title: nomination.courseVersion.title, summary, dueDate: nomination.dueDate, estimatedMinutes: nomination.courseVersion.estimatedMinutes, reminderOffsets: nomination.reminderOffsets, assignedAt: new Date() }, select: { id: true } });
            assignmentId = assignment.id;
            await createLearningReminderPlans(tx, [{ tenantId: actor.tenantId, id: assignment.id, dueDate: nomination.dueDate, reminderOffsets: nomination.reminderOffsets }]);
            if (nomination.employee.userId) await writeLocalizedNotifications(tx, [{ tenantId: actor.tenantId, recipientUserId: nomination.employee.userId, eventType: 'LEARNING_ASSIGNED', businessType: 'LEARNING_ASSIGNMENT', businessId: assignment.id }]);
          } else assignmentId = activeAssignment.id;
        }
        const status = terminalStatus === WorkflowStatus.APPROVED ? 'APPROVED' : 'REJECTED';
        const updated = await tx.learningNomination.updateMany({ where: { tenantId: actor.tenantId, id: nomination.id, status: 'PENDING' }, data: { status, reviewedByUserId: actor.userId, reviewedAt: new Date(), reviewNote: input.comment?.trim() || null } });
        if (!updated.count) throw new ConflictException('Learning nomination changed before this decision was recorded');
        await tx.auditLog.create({ data: { tenantId: actor.tenantId, actorUserId: actor.userId, action: `learning.nomination.${status.toLowerCase()}`, resourceType: 'learning_nomination', resourceId: nomination.id, summary: JSON.stringify({ employeeId: nomination.employeeId, courseVersionId: nomination.courseVersionId, assignmentId }) } });
      }
      if (terminalStatus) {
        const status = terminalStatus === WorkflowStatus.APPROVED ? 'APPROVED' as const : 'REJECTED' as const;
        if (task.instance.businessType === BusinessType.LEAVE_REQUEST || task.instance.businessType === BusinessType.ATTENDANCE_CORRECTION) await applyAttendanceDecision(tx, actor.tenantId, actor.userId, task.instance.businessType, task.instance.businessId, task.instanceId, status);
        if (task.instance.businessType === BusinessType.SALARY_CHANGE) {
          const where = { id: task.instance.businessId, tenantId: actor.tenantId, workflowId: task.instanceId, status: 'PENDING' as const };
          const request = await tx.salaryChange.findFirst({ where, select: { version: true, employee: { select: { status: true } } } });
          if (!request) throw new ConflictException('Salary change request is no longer awaiting approval');
          if (status === 'APPROVED' && !['ACTIVE', 'PENDING_EXIT'].includes(request.employee.status)) throw new ConflictException('Employee is no longer eligible for a salary change');
          const affected = await tx.salaryChange.updateMany({ where: { ...where, version: request.version }, data: { status, version: { increment: 1 } } });
          if (!affected.count) throw new ConflictException('Salary change request changed concurrently');
          if (status === 'APPROVED') await applyApprovedSalaryChange(tx, actor.tenantId, actor.userId, task.instance.businessId);
        }
      }
      if (terminalStatus) {
        await writeLocalizedNotifications(tx, [{ tenantId: actor.tenantId, recipientUserId: task.instance.requesterUserId, eventType: 'APPROVAL_FINISHED', variant: terminalStatus, businessType: task.instance.businessType, businessId: task.instance.businessId }]);
      }
      const updatedTask = await tx.workflowTask.findUniqueOrThrow({ where: { id: task.id } });
      return { task: updatedTask, workflow, resource: {} };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable }).catch(error => {
      if (error instanceof Prisma.PrismaClientKnownRequestError && ['P2002', 'P2034'].includes(error.code)) throw new ConflictException('Workflow or employee employment changed concurrently; refresh before deciding');
      throw error;
    });
  }

  async withdrawInTransaction(tx: Prisma.TransactionClient, actor: ActorContext, businessType: 'LEAVE_REQUEST' | 'ATTENDANCE_CORRECTION' | 'SALARY_CHANGE' | 'LEARNING_NOMINATION', businessId: string, workflowId: string): Promise<void> {
    const claimed = await tx.workflowInstance.updateMany({
      where: { id: workflowId, tenantId: actor.tenantId, requesterUserId: actor.userId, businessType, businessId, status: WorkflowStatus.PENDING },
      data: { status: WorkflowStatus.CANCELLED, completedAt: new Date() },
    });
    if (!claimed.count) throw new ConflictException('Workflow is no longer pending or belongs to another request');
    await tx.workflowTask.updateMany({ where: { tenantId: actor.tenantId, instanceId: workflowId, status: TaskStatus.PENDING }, data: { status: TaskStatus.SKIPPED } });
    await tx.workflowAction.create({ data: { tenantId: actor.tenantId, instanceId: workflowId, actorUserId: actor.userId, action: WorkflowActionType.WITHDRAWN } });
    await writeLocalizedNotifications(tx, [{ tenantId: actor.tenantId, recipientUserId: actor.userId, eventType: 'APPROVAL_WITHDRAWN', businessType, businessId }]);
    await tx.auditLog.create({ data: { tenantId: actor.tenantId, actorUserId: actor.userId, action: 'workflow.withdraw', resourceType: 'workflow_instance', resourceId: workflowId, summary: `Withdrew ${businessType} request` } });
  }

  private async organizationParents(tx: Prisma.TransactionClient, tenantId: string, at: Date) {
    const versions = await tx.orgUnitVersion.findMany({ where: { tenantId, active: true, recordedTo: null, ...effectiveAt(at) } });
    return new Map(versions.map(v => [v.orgUnitId, v.parentOrgUnitId]));
  }

  private ancestors(parents: Map<string, string | null>, id: string) {
    const result: string[] = [];
    let current: string | null = id;
    while (current && parents.has(current) && !result.includes(current)) { result.push(current); current = parents.get(current) ?? null; }
    return result;
  }

  private async positionApprovers(tx: Prisma.TransactionClient, tenantId: string, permission: string | null, ancestors: string[], at: Date, roleId?: string) {
    const assignments = await tx.employmentAssignment.findMany({
      where: { tenantId, cancelledAt: null, ...effectiveAt(at), employee: { user: { status: 'ACTIVE' } } },
      include: { employee: { select: { id: true, userId: true } } },
    });
    const [statuses, positions, mappings] = await Promise.all([
      tx.employeeStatusPeriod.findMany({ where: { tenantId, employeeId: { in: assignments.map(a => a.employeeId) }, ...effectiveAt(at) } }),
      tx.positionVersion.findMany({ where: { tenantId, positionId: { in: assignments.map(a => a.positionId) }, active: true, ...effectiveAt(at) } }),
      tx.positionRoleMapping.findMany({ where: { tenantId, ...(roleId ? { roleId } : {}), cancelledAt: null, ...effectiveAt(at) }, include: { role: { include: { permissions: true } } } }),
    ]);
    const statusAt = new Map(statuses.map(status => [status.employeeId, status.status]));
    const orgAt = new Map(positions.map(position => [position.positionId, position.orgUnitId]));
    return assignments.filter(a => ['ACTIVE', 'PENDING_EXIT'].includes(statusAt.get(a.employeeId) ?? '') && ancestors.includes(orgAt.get(a.positionId) ?? '') && mappings.some(m => m.positionId === a.positionId && m.role.active !== false && m.role.dataScope === 'ORG_SUBTREE' && (permission === null || m.role.permissions.some(p => p.permissionCode === permission)) && !m.role.permissions.some(p => p.permissionCode.startsWith('rbac.') || p.permissionCode === 'workflows.templates.manage') && mappingAllowsAssignment(m.assignmentKinds, a.kind))).flatMap(a => a.employee.userId ? [a.employee.userId] : []);
  }

  /**
   * Who is copied: the named people, the requester's direct supervisor, and holders of the chosen roles whose scope covers
   * the organization of the request. Neither the requester nor the employee it is about is copied (e.g. a salary change).
   */
  private async copyRecipients(tx: Prisma.TransactionClient, tenantId: string, template: { ccUserIds: string[]; ccRoleIds: string[]; ccSupervisor: boolean }, requesterUserId: string, businessType: BusinessType, businessId: string): Promise<string[]> {
    if (!template.ccUserIds.length && !template.ccRoleIds.length && !template.ccSupervisor) return [];
    const { orgUnitId, beneficiaryUserId } = await this.businessContext(tx, tenantId, businessType, businessId);
    const candidates = [...template.ccUserIds];
    if (template.ccSupervisor) {
      const requester = await tx.employee.findFirst({ where: { tenantId, userId: requesterUserId }, select: { supervisorUserId: true } });
      if (requester?.supervisorUserId) candidates.push(requester.supervisorUserId);
    }
    if (template.ccRoleIds.length && orgUnitId) {
      const at = new Date(), ancestors = this.ancestors(await this.organizationParents(tx, tenantId, at), orgUnitId);
      const roles = await tx.role.findMany({ where: { tenantId, active: true, id: { in: template.ccRoleIds } }, include: { orgScopes: true, assignments: { select: { userId: true } } } });
      for (const role of roles) {
        if (organizationScopeAllows(role.dataScope, role.orgScopes.map(scope => scope.orgUnitId), orgUnitId, ancestors)) candidates.push(...role.assignments.map(({ userId }) => userId));
        if (role.dataScope === 'ORG_SUBTREE') candidates.push(...await this.positionApprovers(tx, tenantId, null, ancestors, at, role.id));
      }
    }
    const ids = eligibleApprovers(candidates, requesterUserId, beneficiaryUserId ? [beneficiaryUserId] : []);
    const active = ids.length ? await tx.user.findMany({ where: { tenantId, id: { in: ids }, status: 'ACTIVE', OR: [{ employee: null }, { employee: { status: { notIn: ['SEPARATED', 'CANCELLED', 'SUSPENDED'] } } }] }, select: { id: true } }) : [];
    return active.map(({ id }) => id);
  }

  private async resolveAssignees(tx: Prisma.TransactionClient, tenantId: string, userId: string | null, roleId: string | null, requesterUserId: string, businessType: BusinessType, businessId: string, approverOrgLeader = false) {
    if ([userId, roleId, approverOrgLeader].filter(Boolean).length !== 1) throw new BadRequestException('Workflow step must have exactly one approver selector');
    const businessContext = await this.businessContext(tx, tenantId, businessType, businessId);
    const otherExcluded = businessContext.beneficiaryUserId ? [businessContext.beneficiaryUserId] : [];
    if (userId) {
      const user = await tx.user.findFirst({ where: { id: userId, tenantId, status: 'ACTIVE', OR: [{ employee: null }, { employee: { status: { notIn: ['SEPARATED', 'CANCELLED', 'SUSPENDED'] } } }] }, select: { id: true } });
      if (!user) throw new BadRequestException('Workflow approver is inactive or no longer exists');
      if (!eligibleApprovers([user.id], requesterUserId, otherExcluded).length) throw new BadRequestException('Requester or beneficiary cannot be their own approver');
      if (!businessContext.orgUnitId) throw new BadRequestException('Approval business organization could not be resolved');
      const at = new Date(), permission = businessPermissions[businessType];
      const parents = await this.organizationParents(tx, tenantId, at);
      const ancestors = this.ancestors(parents, businessContext.orgUnitId);
      if (!ancestors.length) throw new BadRequestException('Approval business organization is not effective');
      const direct = await tx.userRole.findMany({
        where: { tenantId, userId: user.id, role: { active: true, permissions: { some: { permissionCode: permission } } } },
        include: { role: { include: { permissions: true, orgScopes: true } } },
      });
      if (direct.some(link => link.userId === user.id && link.role.active !== false && link.role.permissions.some(p => p.permissionCode === permission) && organizationScopeAllows(link.role.dataScope, link.role.orgScopes.map(scope => scope.orgUnitId), businessContext.orgUnitId!, ancestors))) return [user.id];
      if ((await this.positionApprovers(tx, tenantId, permission, ancestors, at)).includes(user.id)) return [user.id];
      throw new BadRequestException('Named approver lacks the required business approval scope');
    }
    if (!businessContext.orgUnitId) throw new BadRequestException('Approval business organization could not be resolved');
    const at = new Date(), permission = businessPermissions[businessType];
    const parents = await this.organizationParents(tx, tenantId, at);
    const ancestors = this.ancestors(parents, businessContext.orgUnitId);
    if (!ancestors.length) throw new BadRequestException('Approval business organization is not effective');
    if (approverOrgLeader) {
      const [bindings, positions, statusPeriods] = await Promise.all([
        tx.orgLeadershipBinding.findMany({ where: { tenantId, orgUnitId: { in: ancestors }, cancelledAt: null, ...effectiveAt(at) } }),
        tx.positionVersion.findMany({ where: { tenantId, active: true, ...effectiveAt(at) } }),
        tx.employeeStatusPeriod.findMany({ where: { tenantId, ...effectiveAt(at) } }),
      ]);
      const activePositions = new Set(positions.filter(p => parents.has(p.orgUnitId)).map(p => p.positionId));
      const statuses = new Map(statusPeriods.map(s => [s.employeeId, s.status]));
      const assignments = await tx.employmentAssignment.findMany({ where: { tenantId, positionId: { in: [...activePositions] }, cancelledAt: null, ...effectiveAt(at), employee: { user: { status: 'ACTIVE' } } }, include: { employee: { select: { id: true, userId: true } } } });
      const [direct, derived] = await Promise.all([
        tx.userRole.findMany({ where: { tenantId, role: { active: true, permissions: { some: { permissionCode: permission } } }, user: { status: 'ACTIVE' } }, include: { role: { include: { permissions: true, orgScopes: true } } } }),
        this.positionApprovers(tx, tenantId, permission, ancestors, at),
      ]);
      const permitted = new Set([...direct.filter(link => link.role.active !== false && link.role.permissions.some(p => p.permissionCode === permission) && organizationScopeAllows(link.role.dataScope, link.role.orgScopes.map(scope => scope.orgUnitId), businessContext.orgUnitId!, ancestors)).map(link => link.userId), ...derived]);
      for (const orgId of ancestors) for (const kind of ['ACTING', 'PRIMARY', 'DEPUTY']) {
        const current = bindings.filter(binding => binding.orgUnitId === orgId && binding.kind === kind && activePositions.has(binding.positionId));
        const candidates = assignments.filter(a => ['ACTIVE', 'PENDING_EXIT'].includes(statuses.get(a.employeeId) ?? '') && current.some(binding => binding.positionId === a.positionId && (binding.selection === 'ANY_ONE' || a.kind === 'PRIMARY'))).flatMap(a => a.employee.userId && permitted.has(a.employee.userId) ? [a.employee.userId] : []);
        const eligible = eligibleApprovers(candidates, requesterUserId, otherExcluded);
        if (eligible.length) return eligible;
      }
      throw new BadRequestException('No eligible organization leader has the required business approval permission');
    }
    const role = await tx.role.findFirst({ where: { tenantId, id: roleId! }, include: { permissions: true, orgScopes: true } });
    if (!role || role.active === false || !role.permissions.some(p => p.permissionCode === permission)) throw new BadRequestException('Approver role lacks the required business approval action');
    const directAllowed = organizationScopeAllows(role.dataScope, role.orgScopes.map(scope => scope.orgUnitId), businessContext.orgUnitId, ancestors);
    const assignments = directAllowed ? await tx.userRole.findMany({ where: { tenantId, roleId: roleId!, user: { status: 'ACTIVE', OR: [{ employee: null }, { employee: { status: { notIn: ['SEPARATED', 'CANCELLED', 'SUSPENDED'] } } }] } }, select: { userId: true } }) : [];
    const derived = role.dataScope === 'ORG_SUBTREE' ? await this.positionApprovers(tx, tenantId, permission, ancestors, at, role.id) : [];
    const assignees = eligibleApprovers([...assignments.map(a => a.userId), ...derived], requesterUserId, otherExcluded);
    if (!assignees.length) throw new BadRequestException('Workflow approver role has no active users');
    return assignees;
  }

  private async refreshOrganizationLeaderTasks(actor: ActorContext) {
    return this.prisma.$transaction(async tx => {
      const instances = await tx.workflowInstance.findMany({ where: { tenantId: actor.tenantId, status: 'PENDING', template: { steps: { some: { approverOrgLeader: true } } } }, include: { template: { include: { steps: true } }, tasks: { where: { status: 'PENDING' } } } });
      for (const instance of instances) {
        const step = instance.template?.steps.find(s => s.stepOrder === instance.currentStep);
        if (!step?.approverOrgLeader) continue;
        let assignees: string[] = [], blocked: string | null = null;
        try { assignees = await this.resolveAssignees(tx, actor.tenantId, step.approverUserId, step.approverRoleId, instance.requesterUserId, instance.businessType, instance.businessId, true); }
        catch (error) { if (!(error instanceof BadRequestException)) throw error; blocked = error.message; }
        const pending = instance.tasks.filter(task => task.stepOrder === instance.currentStep);
        const removed = pending.filter(task => !assignees.includes(task.assigneeUserId));
        const added = assignees.filter(id => !pending.some(task => task.assigneeUserId === id));
        const latest = await tx.organizationEvent.findFirst({ where: { tenantId: actor.tenantId, resourceId: instance.id, type: { in: ['APPROVAL_ROUTING_BLOCKED', 'ROUTING_UPDATED'] } }, orderBy: { createdAt: 'desc' } });
        if (removed.length) await tx.workflowTask.updateMany({ where: { tenantId: actor.tenantId, id: { in: removed.map(task => task.id) }, status: 'PENDING' }, data: { status: 'SKIPPED', comment: 'Organization leader assignment is no longer effective' } });
        if (added.length) {
          await tx.workflowTask.createMany({ data: added.map(assigneeUserId => ({ tenantId: actor.tenantId, instanceId: instance.id, stepOrder: instance.currentStep, assigneeUserId })) });
          await writeLocalizedNotifications(tx, added.map(recipientUserId => ({ tenantId: actor.tenantId, recipientUserId, eventType: 'APPROVAL_REQUIRED', variant: 'REASSIGNED', businessType: instance.businessType, businessId: instance.businessId })));
        }
        const wasBlocked = latest?.type === 'APPROVAL_ROUTING_BLOCKED' && (latest.payload as Record<string, unknown>).stepOrder === instance.currentStep;
        if (added.length || removed.length || (blocked && !wasBlocked) || (!blocked && wasBlocked)) {
          const payload = { stepOrder: instance.currentStep, added, removed: removed.map(task => task.assigneeUserId), blocked };
          await tx.organizationEvent.create({ data: { tenantId: actor.tenantId, type: blocked ? 'APPROVAL_ROUTING_BLOCKED' : 'ROUTING_UPDATED', resourceId: instance.id, effectiveAt: new Date(), payload } });
          await tx.auditLog.create({ data: { tenantId: actor.tenantId, actorUserId: actor.userId, action: blocked ? 'workflow.routing.blocked' : 'workflow.routing.updated', resourceType: 'workflow_instance', resourceId: instance.id, summary: JSON.stringify(payload) } });
        }
      }
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }

  private async businessContext(tx: Prisma.TransactionClient, tenantId: string, type: BusinessType, id: string): Promise<{ orgUnitId: string | null; beneficiaryUserId: string | null }> {
    const where = { tenantId, id };
    if (type === BusinessType.LEARNING_NOMINATION) {
      const nomination = await tx.learningNomination.findFirst({ where, select: { employee: { select: { orgUnitId: true, userId: true } } } });
      return { orgUnitId: nomination?.employee.orgUnitId ?? null, beneficiaryUserId: nomination?.employee.userId ?? null };
    }
    if (type === BusinessType.HC_REQUEST) {
      const request = await tx.hCRequest.findFirst({ where, select: { orgUnitId: true, requesterUserId: true } });
      return { orgUnitId: request?.orgUnitId ?? null, beneficiaryUserId: request?.requesterUserId ?? null };
    }
    const select = { employee: { select: { userId: true, orgUnitId: true } } };
    let record: { employee: { userId: string | null; orgUnitId: string } } | null = null;
    if (type === BusinessType.LEAVE_REQUEST) record = await tx.leaveRequest.findFirst({ where, select });
    if (type === BusinessType.ATTENDANCE_CORRECTION) record = await tx.attendanceCorrection.findFirst({ where, select });
    if (type === BusinessType.SALARY_CHANGE) {
      const salary = await tx.salaryChange.findFirst({ where, select: { employee: { select: { id: true, userId: true } } } });
      if (salary) {
        const assignment = await tx.employmentAssignment.findFirst({
          where: { tenantId, employeeId: salary.employee.id, kind: 'PRIMARY', cancelledAt: null, ...effectiveAt(new Date()) },
          orderBy: [{ validFrom: 'desc' }, { id: 'desc' }],
          select: { position: { select: { versions: { where: { active: true, ...effectiveAt(new Date()) }, orderBy: [{ validFrom: 'desc' }, { id: 'desc' }], take: 1, select: { orgUnitId: true } } } } },
        });
        return { orgUnitId: assignment?.position.versions[0]?.orgUnitId ?? null, beneficiaryUserId: salary.employee.userId };
      }
    }
    if (type === BusinessType.EMPLOYEE_TRANSFER || type === BusinessType.EMPLOYEE_SEPARATION) record = await tx.employeeChange.findFirst({ where, select });
    return { orgUnitId: record?.employee.orgUnitId ?? null, beneficiaryUserId: record?.employee.userId ?? null };
  }

  private async assertSalaryChangeScope(tx: Prisma.TransactionClient, actor: ActorContext, businessId: string) {
    if (!actor.permissionCodes.includes('payroll.salary_change') || !this.employeeScopes) throw new ForbiddenException('Missing salary change scope');
    const employee = await this.employeeScopes.where(actor, 'payroll.salary_change', tx);
    const request = await tx.salaryChange.findFirst({ where: { id: businessId, tenantId: actor.tenantId, employee }, select: { id: true } });
    if (!request) throw new ForbiddenException('Salary change is outside the current employee scope');
  }

  private async currentTaskAssignees(tx: Prisma.TransactionClient, tenantId: string, task: { instance: { requesterUserId: string; businessType: BusinessType; businessId: string }; stepOrder: number }, step: { approverUserId: string | null; approverRoleId: string | null; approverOrgLeader: boolean }) {
    try {
      return await this.resolveAssignees(tx, tenantId, step.approverUserId, step.approverRoleId, task.instance.requesterUserId, task.instance.businessType, task.instance.businessId, step.approverOrgLeader);
    } catch (error) {
      if (task.instance.businessType === BusinessType.SALARY_CHANGE && error instanceof BadRequestException && /Approval business organization|Named approver lacks/.test(error.message)) throw new ForbiddenException('Approval assignment is no longer effective');
      throw error;
    }
  }
}
