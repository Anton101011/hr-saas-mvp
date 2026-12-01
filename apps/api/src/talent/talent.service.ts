import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { DataScope, Prisma } from '@northstar/database';
import { ActorContext } from '../auth/auth.types';
import { EmployeeScopeService } from '../platform/employee-scope.service';
import { rolesForPermission } from '../platform/authorization-policy';
import { PrismaService } from '../prisma.service';
import { CompleteDevelopmentActionInput, CreateDevelopmentActionInput, CreateDevelopmentGoalInput, CreateDevelopmentPlanInput, CreateTalentNominationInput, ReviewTalentNominationInput, UpdateDevelopmentPlanInput } from './talent.dto';

type Tx = Prisma.TransactionClient;
const planSelect = { id: true, title: true, status: true, version: true, createdAt: true, careerTargetProfile: { select: { id: true, code: true, name: true, state: true } }, goals: { select: { id: true, title: true, description: true, targetDate: true, version: true, competency: { select: { id: true, code: true, name: true } }, actions: { select: { id: true, type: true, title: true, details: true, dueAt: true, status: true, version: true, completedAt: true, completionNote: true, trainingSession: { select: { id: true, startsAt: true, course: { select: { title: true } } } } } } } } } satisfies Prisma.DevelopmentPlanSelect;

@Injectable()
export class TalentService {
  constructor(private readonly prisma: PrismaService, private readonly scopes: EmployeeScopeService) {}
  private require(actor: ActorContext, permission: string) { if (!actor.permissionCodes.includes(permission)) throw new ForbiddenException(`${permission} is required`); }
  private requireTenant(actor: ActorContext, permission: 'talent.review') { if (!rolesForPermission(actor.roles, permission).some(role => role.dataScope === DataScope.TENANT)) throw new ForbiddenException(`Tenant-wide ${permission} is required`); }
  private async audit(tx: Tx, actor: ActorContext, action: string, type: string, id: string) { await tx.auditLog.create({ data: { tenantId: actor.tenantId, actorUserId: actor.userId, action, resourceType: type, resourceId: id, summary: 'Talent development workflow action' } }); }
  private async linkedEmployee(tx: Tx, actor: ActorContext) {
    if (!actor.employeeId) throw new NotFoundException('Employee binding not found');
    const row = await tx.employee.findFirst({ where: { tenantId: actor.tenantId, id: actor.employeeId, userId: actor.userId, status: { in: ['ACTIVE', 'PENDING_EXIT'] } }, select: { id: true } });
    if (!row) throw new NotFoundException('Employee binding not found'); return row;
  }
  private async planForActor(tx: Tx, actor: ActorContext, id: string) {
    const employee = actor.employeeId ? await tx.employee.findFirst({ where: { tenantId: actor.tenantId, id: actor.employeeId, userId: actor.userId }, select: { id: true } }) : null;
    const own = employee ? await tx.developmentPlan.findFirst({ where: { tenantId: actor.tenantId, id, employeeId: employee.id }, select: { id: true, employeeId: true, status: true } }) : null;
    if (own) { this.require(actor, 'talent.read_self'); return own; }
    this.require(actor, 'talent.manage');
    const scope = await this.scopes.where(actor, 'talent.manage', tx);
    const plan = await tx.developmentPlan.findFirst({ where: { tenantId: actor.tenantId, id, employee: scope }, select: { id: true, employeeId: true, status: true } });
    if (!plan) throw new NotFoundException('Development plan not found'); return plan;
  }

  async mine(actor: ActorContext) {
    this.require(actor, 'talent.read_self');
    return this.prisma.$transaction(async tx => { const employee = await this.linkedEmployee(tx, actor); return tx.developmentPlan.findMany({ where: { tenantId: actor.tenantId, employeeId: employee.id }, select: planSelect, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: 50 }); }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
  }
  async team(actor: ActorContext) {
    this.require(actor, 'talent.manage'); const scope = await this.scopes.where(actor, 'talent.manage');
    return this.prisma.developmentPlan.findMany({ where: { tenantId: actor.tenantId, employee: scope }, select: { ...planSelect, employee: { select: { id: true, employeeNo: true, fullName: true } } }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: 100 });
  }
  async employees(actor: ActorContext, search: string, permission: 'talent.manage' | 'talent.nominate') {
    this.require(actor, permission); const scope = await this.scopes.where(actor, permission);
    const query = search.trim().slice(0, 100);
    return this.prisma.employee.findMany({ where: { AND: [scope, { tenantId: actor.tenantId, status: 'ACTIVE', ...(query ? { OR: [{ employeeNo: { contains: query, mode: 'insensitive' } }, { fullName: { contains: query, mode: 'insensitive' } }] } : {}) }] }, select: { id: true, employeeNo: true, fullName: true }, orderBy: [{ employeeNo: 'asc' }, { id: 'asc' }], take: 50 });
  }
  async careerProfiles(actor: ActorContext) {
    if (!actor.permissionCodes.includes('talent.read_self') && !actor.permissionCodes.includes('talent.manage')) throw new ForbiddenException('Talent profile permission is required');
    return this.prisma.jobProfile.findMany({ where: { tenantId: actor.tenantId, state: 'PUBLISHED' }, select: { id: true, code: true, name: true }, orderBy: [{ code: 'asc' }, { id: 'asc' }], take: 100 });
  }
  async competencies(actor: ActorContext) {
    if (!actor.permissionCodes.includes('talent.read_self') && !actor.permissionCodes.includes('talent.manage')) throw new ForbiddenException('Talent competency permission is required');
    return this.prisma.competency.findMany({ where: { tenantId: actor.tenantId, active: true }, select: { id: true, code: true, name: true }, orderBy: [{ code: 'asc' }, { id: 'asc' }], take: 100 });
  }
  async trainingSessions(actor: ActorContext) {
    if (!actor.permissionCodes.includes('talent.read_self') && !actor.permissionCodes.includes('talent.manage')) throw new ForbiddenException('Talent training permission is required');
    return this.prisma.trainingSession.findMany({ where: { tenantId: actor.tenantId, status: 'SCHEDULED', startsAt: { gt: new Date() }, course: { status: 'PUBLISHED' } }, select: { id: true, startsAt: true, location: true, course: { select: { title: true } } }, orderBy: [{ startsAt: 'asc' }, { id: 'asc' }], take: 100 });
  }
  async detail(actor: ActorContext, id: string) {
    return this.prisma.$transaction(async tx => { await this.planForActor(tx, actor, id); return tx.developmentPlan.findFirstOrThrow({ where: { tenantId: actor.tenantId, id }, select: { ...planSelect, employee: { select: { id: true, employeeNo: true, fullName: true } } } }); }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
  }
  async createPlan(actor: ActorContext, input: CreateDevelopmentPlanInput) {
    return this.prisma.$transaction(async tx => {
      let employeeId: string;
      if (input.employeeId && input.employeeId !== actor.employeeId) {
        this.require(actor, 'talent.manage'); const scope = await this.scopes.where(actor, 'talent.manage', tx);
        const employee = await tx.employee.findFirst({ where: { AND: [scope, { tenantId: actor.tenantId, id: input.employeeId, status: 'ACTIVE' }] }, select: { id: true } });
        if (!employee) throw new NotFoundException('Active employee not found'); employeeId = employee.id;
      } else { this.require(actor, 'talent.read_self'); employeeId = (await this.linkedEmployee(tx, actor)).id; }
      if (input.careerTargetProfileId) {
        const profile = await tx.jobProfile.findFirst({ where: { tenantId: actor.tenantId, id: input.careerTargetProfileId, state: 'PUBLISHED' }, select: { id: true } });
        if (!profile) throw new NotFoundException('Published career profile not found');
      }
      const plan = await tx.developmentPlan.create({ data: { tenantId: actor.tenantId, employeeId, createdByUserId: actor.userId, title: input.title.trim(), careerTargetProfileId: input.careerTargetProfileId ?? null }, select: { id: true, version: true } });
      await this.audit(tx, actor, 'talent.plan.create', 'development_plan', plan.id);
      return plan;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }
  async createGoal(actor: ActorContext, planId: string, input: CreateDevelopmentGoalInput) {
    return this.prisma.$transaction(async tx => {
      const plan = await this.planForActor(tx, actor, planId);
      if (plan.status !== 'ACTIVE') throw new ConflictException('Only active development plans accept goals');
      if (input.competencyId && !await tx.competency.findFirst({ where: { tenantId: actor.tenantId, id: input.competencyId, active: true }, select: { id: true } })) throw new NotFoundException('Active competency not found');
      const goal = await tx.developmentGoal.create({ data: { tenantId: actor.tenantId, planId, employeeId: plan.employeeId, createdByUserId: actor.userId, title: input.title.trim(), description: input.description.trim(), competencyId: input.competencyId ?? null, targetDate: input.targetDate ? new Date(`${input.targetDate.slice(0, 10)}T00:00:00.000Z`) : null } });
      await this.audit(tx, actor, 'talent.goal.create', 'development_goal', goal.id); return goal;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }
  async updatePlan(actor: ActorContext, id: string, input: UpdateDevelopmentPlanInput) {
    return this.prisma.$transaction(async tx => {
      const plan = await this.planForActor(tx, actor, id);
      const current = await tx.developmentPlan.findFirst({ where: { tenantId: actor.tenantId, id }, select: { version: true, status: true } });
      if (!current || current.version !== input.expectedVersion || current.status !== 'ACTIVE') throw new ConflictException('Development plan changed or is no longer active');
      const changed = await tx.developmentPlan.updateMany({ where: { tenantId: actor.tenantId, id, version: input.expectedVersion, status: 'ACTIVE' }, data: { status: input.status, version: { increment: 1 } } });
      if (!changed.count) throw new ConflictException('Development plan changed concurrently');
      await this.audit(tx, actor, 'talent.plan.update', 'development_plan', id); return tx.developmentPlan.findFirstOrThrow({ where: { tenantId: actor.tenantId, id } });
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }
  async createAction(actor: ActorContext, goalId: string, input: CreateDevelopmentActionInput) {
    return this.prisma.$transaction(async tx => {
      const goal = await tx.developmentGoal.findFirst({ where: { tenantId: actor.tenantId, id: goalId }, select: { id: true, employeeId: true, plan: { select: { id: true, status: true } } } });
      if (!goal) throw new NotFoundException('Development goal not found');
      const plan = await this.planForActor(tx, actor, goal.plan.id);
      if (plan.status !== 'ACTIVE') throw new ConflictException('Only active development plans accept actions');
      if (input.type === 'COURSE' && !input.trainingSessionId) throw new BadRequestException('Select a training session for a course action');
      if (input.type !== 'COURSE' && input.trainingSessionId) throw new BadRequestException('Only a course action can link a training session');
      if (input.trainingSessionId && !await tx.trainingSession.findFirst({ where: { tenantId: actor.tenantId, id: input.trainingSessionId, status: 'SCHEDULED', course: { status: 'PUBLISHED' } }, select: { id: true } })) throw new NotFoundException('Open training session not found');
      const action = await tx.developmentAction.create({ data: { tenantId: actor.tenantId, goalId, employeeId: goal.employeeId, createdByUserId: actor.userId, type: input.type, title: input.title.trim(), details: input.details.trim(), trainingSessionId: input.trainingSessionId ?? null, dueAt: input.dueAt ? new Date(`${input.dueAt.slice(0, 10)}T00:00:00.000Z`) : null } });
      await this.audit(tx, actor, 'talent.action.create', 'development_action', action.id); return action;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }
  async completeAction(actor: ActorContext, id: string, input: CompleteDevelopmentActionInput) {
    return this.prisma.$transaction(async tx => {
      const action = await tx.developmentAction.findFirst({ where: { tenantId: actor.tenantId, id }, select: { id: true, employeeId: true, status: true, version: true, trainingSessionId: true, goal: { select: { planId: true } } } });
      if (!action) throw new NotFoundException('Development action not found');
      await this.planForActor(tx, actor, action.goal.planId);
      if (action.version !== input.expectedVersion || action.status !== 'PLANNED') throw new ConflictException('Development action changed or is not planned');
      if (action.trainingSessionId) {
        const employee = await tx.employee.findFirst({ where: { tenantId: actor.tenantId, id: action.employeeId, userId: actor.userId }, select: { id: true } });
        if (!employee || !await tx.trainingParticipation.findFirst({ where: { tenantId: actor.tenantId, sessionId: action.trainingSessionId, employeeId: action.employeeId, status: 'ATTENDED', session: { status: 'COMPLETED' } }, select: { id: true } })) throw new ConflictException('Linked training action requires recorded attendance after the session');
      }
      const changed = await tx.developmentAction.updateMany({ where: { tenantId: actor.tenantId, id, status: 'PLANNED', version: input.expectedVersion }, data: { status: 'COMPLETED', completedAt: new Date(), completionNote: input.completionNote?.trim() || null, version: { increment: 1 } } });
      if (!changed.count) throw new ConflictException('Development action changed concurrently');
      await this.audit(tx, actor, 'talent.action.complete', 'development_action', id); return tx.developmentAction.findFirstOrThrow({ where: { tenantId: actor.tenantId, id } });
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }

  async positions(actor: ActorContext) { this.require(actor, 'talent.nominate'); return this.prisma.position.findMany({ where: { tenantId: actor.tenantId, active: true }, select: { id: true, code: true, title: true }, orderBy: [{ code: 'asc' }, { id: 'asc' }], take: 200 }); }
  async nominate(actor: ActorContext, input: CreateTalentNominationInput) {
    this.require(actor, 'talent.nominate');
    return this.prisma.$transaction(async tx => {
      const scope = await this.scopes.where(actor, 'talent.nominate', tx);
      const employee = await tx.employee.findFirst({ where: { AND: [scope, { tenantId: actor.tenantId, id: input.employeeId, status: 'ACTIVE' }] }, select: { id: true } });
      if (!employee || !await tx.position.findFirst({ where: { tenantId: actor.tenantId, id: input.targetPositionId, active: true }, select: { id: true } })) throw new NotFoundException('Active employee or target position not found');
      const item = await tx.talentNomination.create({ data: { tenantId: actor.tenantId, employeeId: employee.id, targetPositionId: input.targetPositionId, nominatedByUserId: actor.userId, rationale: input.rationale.trim() } });
      await tx.talentNominationEvent.create({ data: { tenantId: actor.tenantId, nominationId: item.id, actorUserId: actor.userId, eventType: 'NOMINATED', details: { status: item.status } } });
      await this.audit(tx, actor, 'talent.nomination.create', 'talent_nomination', item.id); return item;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }
  async nominations(actor: ActorContext) {
    this.requireTenant(actor, 'talent.review');
    return this.prisma.talentNomination.findMany({ where: { tenantId: actor.tenantId }, select: { id: true, status: true, version: true, rationale: true, reviewNote: true, nominatedAt: true, reviewedAt: true, employee: { select: { id: true, employeeNo: true, fullName: true } }, targetPosition: { select: { id: true, code: true, title: true } } }, orderBy: [{ nominatedAt: 'desc' }, { id: 'desc' }], take: 100 });
  }
  async reviewNomination(actor: ActorContext, id: string, input: ReviewTalentNominationInput) {
    this.requireTenant(actor, 'talent.review');
    return this.prisma.$transaction(async tx => {
      const item = await tx.talentNomination.findFirst({ where: { tenantId: actor.tenantId, id }, select: { id: true, version: true, status: true } });
      if (!item) throw new NotFoundException('Talent nomination not found');
      if (item.version !== input.expectedVersion || item.status !== 'PENDING') throw new ConflictException('Nomination is no longer pending at this version');
      const reviewedAt = new Date();
      const changed = await tx.talentNomination.updateMany({ where: { tenantId: actor.tenantId, id, version: input.expectedVersion, status: 'PENDING' }, data: { status: input.status, version: { increment: 1 }, reviewedByUserId: actor.userId, reviewedAt, reviewNote: input.note.trim() } });
      if (!changed.count) throw new ConflictException('Nomination changed concurrently');
      await tx.talentNominationEvent.create({ data: { tenantId: actor.tenantId, nominationId: id, actorUserId: actor.userId, eventType: input.status, details: { status: input.status } } });
      await this.audit(tx, actor, 'talent.nomination.review', 'talent_nomination', id);
      return tx.talentNomination.findFirstOrThrow({ where: { tenantId: actor.tenantId, id } });
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }
  async nominationHistory(actor: ActorContext, id: string) {
    this.requireTenant(actor, 'talent.review');
    if (!await this.prisma.talentNomination.findFirst({ where: { tenantId: actor.tenantId, id }, select: { id: true } })) throw new NotFoundException('Talent nomination not found');
    return this.prisma.talentNominationEvent.findMany({ where: { tenantId: actor.tenantId, nominationId: id }, select: { id: true, eventType: true, details: true, createdAt: true }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] });
  }
}
