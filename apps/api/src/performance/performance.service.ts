import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { DataScope, Prisma } from '@northstar/database';
import { ActorContext } from '../auth/auth.types';
import { EmployeeScopeService } from '../platform/employee-scope.service';
import { rolesForPermission } from '../platform/authorization-policy';
import { PrismaService } from '../prisma.service';
import { CreatePerformanceCycleInput, CreatePerformanceGoalInput, CreatePerformanceReviewInput, PerformanceAppealResolutionInput, PerformanceCycleStatusInput, PerformanceGoalResultInput, PerformanceManagerSubmitInput, PerformanceResponseInput, PerformanceSelfSubmitInput } from './performance.dto';

type Tx = Prisma.TransactionClient;
@Injectable()
export class PerformanceService {
  constructor(private readonly prisma: PrismaService, private readonly scopes: EmployeeScopeService) {}

  private require(actor: ActorContext, permission: string) { if (!actor.permissionCodes.includes(permission)) throw new ForbiddenException(`${permission} is required`); }
  private requireTenant(actor: ActorContext, permission: string) {
    if (!rolesForPermission(actor.roles, permission).some(role => role.dataScope === DataScope.TENANT)) throw new ForbiddenException(`Tenant-wide ${permission} is required`);
  }
  private async event(tx: Tx, actor: ActorContext, reviewId: string, eventType: string, details: object = {}) {
    await tx.performanceReviewEvent.create({ data: { tenantId: actor.tenantId, reviewId, actorUserId: actor.userId, eventType, details } });
  }
  private async linkedEmployee(tx: Tx, actor: ActorContext) {
    if (!actor.employeeId) throw new NotFoundException('Employee binding not found');
    const employee = await tx.employee.findFirst({ where: { tenantId: actor.tenantId, id: actor.employeeId, userId: actor.userId }, select: { id: true } });
    if (!employee) throw new NotFoundException('Employee binding not found');
    return employee;
  }
  private async managerReview(tx: Tx, actor: ActorContext, reviewId: string) {
    this.require(actor, 'performance.review');
    const scope = await this.scopes.where(actor, 'performance.review', tx);
    const review = await tx.performanceReview.findFirst({ where: { tenantId: actor.tenantId, id: reviewId, managerUserId: actor.userId, employee: { AND: [scope, { supervisorUserId: actor.userId }] } }, select: { id: true, cycleId: true, employeeId: true, managerUserId: true, status: true, version: true, cycle: { select: { status: true } } } });
    if (!review) throw new NotFoundException('Performance review not found');
    return review;
  }

  async cycles(actor: ActorContext) {
    if (!actor.permissionCodes.includes('performance.read_self') && !actor.permissionCodes.includes('performance.read') && !actor.permissionCodes.includes('performance.manage')) throw new ForbiddenException('Performance read permission is required');
    return this.prisma.performanceCycle.findMany({ where: { tenantId: actor.tenantId }, select: { id: true, name: true, startsAt: true, endsAt: true, status: true, version: true }, orderBy: [{ startsAt: 'desc' }, { id: 'desc' }], take: 50 });
  }
  async employees(actor: ActorContext, search: string) {
    this.requireTenant(actor, 'performance.manage');
    const query = search.trim().slice(0, 100);
    return this.prisma.employee.findMany({ where: { tenantId: actor.tenantId, status: 'ACTIVE', ...(query ? { OR: [{ employeeNo: { contains: query, mode: 'insensitive' } }, { fullName: { contains: query, mode: 'insensitive' } }] } : {}) }, select: { id: true, employeeNo: true, fullName: true }, orderBy: [{ employeeNo: 'asc' }, { id: 'asc' }], take: 50 });
  }
  async createCycle(actor: ActorContext, input: CreatePerformanceCycleInput) {
    this.requireTenant(actor, 'performance.manage');
    const startsAt = new Date(input.startsAt), endsAt = new Date(input.endsAt), name = input.name.trim();
    if (!name || !Number.isFinite(startsAt.getTime()) || !Number.isFinite(endsAt.getTime()) || endsAt <= startsAt) throw new BadRequestException('Cycle name and valid start/end dates are required');
    return this.prisma.performanceCycle.create({ data: { tenantId: actor.tenantId, createdByUserId: actor.userId, name, startsAt, endsAt } });
  }
  async updateCycle(actor: ActorContext, id: string, input: PerformanceCycleStatusInput) {
    this.requireTenant(actor, 'performance.manage');
    return this.prisma.$transaction(async tx => {
      const cycle = await tx.performanceCycle.findFirst({ where: { tenantId: actor.tenantId, id }, select: { id: true, status: true, version: true } });
      if (!cycle) throw new NotFoundException('Performance cycle not found');
      if (cycle.version !== input.expectedVersion || !(cycle.status === 'DRAFT' && input.status === 'OPEN' || cycle.status === 'OPEN' && input.status === 'CLOSED')) throw new ConflictException('Performance cycle state changed; refresh and retry');
      const changed = await tx.performanceCycle.updateMany({ where: { tenantId: actor.tenantId, id, version: input.expectedVersion, status: cycle.status }, data: { status: input.status, version: { increment: 1 } } });
      if (!changed.count) throw new ConflictException('Performance cycle changed concurrently');
      return tx.performanceCycle.findFirstOrThrow({ where: { tenantId: actor.tenantId, id } });
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }

  async createReview(actor: ActorContext, input: CreatePerformanceReviewInput) {
    this.requireTenant(actor, 'performance.manage');
    return this.prisma.$transaction(async tx => {
      const cycle = await tx.performanceCycle.findFirst({ where: { tenantId: actor.tenantId, id: input.cycleId, status: 'OPEN' }, select: { id: true } });
      const employee = await tx.employee.findFirst({ where: { tenantId: actor.tenantId, id: input.employeeId, status: 'ACTIVE' }, select: { id: true, userId: true, supervisorUserId: true } });
      if (!cycle || !employee) throw new NotFoundException('Open cycle or active employee not found');
      if (!employee.supervisorUserId || employee.supervisorUserId === employee.userId) throw new ConflictException('A distinct current supervisor is required before creating a review');
      const review = await tx.performanceReview.create({ data: { tenantId: actor.tenantId, cycleId: cycle.id, employeeId: employee.id, managerUserId: employee.supervisorUserId, createdByUserId: actor.userId } });
      await this.event(tx, actor, review.id, 'REVIEW_CREATED');
      return review;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable }).catch(error => {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') throw new ConflictException('This employee already has a review in the cycle');
      throw error;
    });
  }

  async listMine(actor: ActorContext) {
    this.require(actor, 'performance.read_self');
    return this.prisma.$transaction(async tx => {
      const employee = await this.linkedEmployee(tx, actor);
      return tx.performanceReview.findMany({ where: { tenantId: actor.tenantId, employeeId: employee.id }, select: { id: true, status: true, version: true, selfSummary: true, managerSummary: true, managerScore: true, appealNote: true, appealOutcome: true, appealResolutionNote: true, createdAt: true, cycle: { select: { id: true, name: true, startsAt: true, endsAt: true, status: true } }, goals: { select: { id: true, title: true, target: true, weight: true, selfResult: true, managerResult: true, version: true } } }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: 50 });
    }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
  }
  async listManager(actor: ActorContext) {
    this.require(actor, 'performance.review');
    const scope = await this.scopes.where(actor, 'performance.review');
    return this.prisma.performanceReview.findMany({ where: { tenantId: actor.tenantId, managerUserId: actor.userId, employee: { AND: [scope, { supervisorUserId: actor.userId }] } }, select: { id: true, status: true, version: true, createdAt: true, employee: { select: { id: true, employeeNo: true, fullName: true } }, cycle: { select: { name: true, status: true } } }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: 100 });
  }
  async createGoal(actor: ActorContext, reviewId: string, input: CreatePerformanceGoalInput) {
    return this.prisma.$transaction(async tx => {
      const review = await this.managerReview(tx, actor, reviewId);
      if (review.status !== 'DRAFT' || review.cycle.status !== 'OPEN') throw new ConflictException('Targets can only be added before self assessment in an open cycle');
      const goal = await tx.performanceGoal.create({ data: { tenantId: actor.tenantId, reviewId, cycleId: review.cycleId, employeeId: review.employeeId, createdByUserId: actor.userId, title: input.title.trim(), target: input.target.trim(), weight: input.weight } });
      await this.event(tx, actor, reviewId, 'GOAL_ADDED', { goalId: goal.id, weight: goal.weight });
      return goal;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }
  async setGoalResult(actor: ActorContext, goalId: string, input: PerformanceGoalResultInput, side: 'self' | 'manager') {
    return this.prisma.$transaction(async tx => {
      const goal = await tx.performanceGoal.findFirst({ where: { tenantId: actor.tenantId, id: goalId }, select: { id: true, reviewId: true, employeeId: true, version: true, review: { select: { status: true, cycle: { select: { status: true } } } } } });
      if (!goal) throw new NotFoundException('Performance goal not found');
      if (goal.version !== input.expectedVersion || goal.review.cycle.status !== 'OPEN') throw new ConflictException('Performance goal changed or cycle is closed');
      if (side === 'self') {
        this.require(actor, 'performance.self_assess');
        const employee = await this.linkedEmployee(tx, actor);
        if (employee.id !== goal.employeeId || goal.review.status !== 'DRAFT') throw new NotFoundException('Performance goal not found');
      } else {
        const review = await this.managerReview(tx, actor, goal.reviewId);
        if (review.employeeId !== goal.employeeId || !['DRAFT', 'SELF_SUBMITTED'].includes(review.status)) throw new ConflictException('Manager goal result is no longer editable');
      }
      const field = side === 'self' ? 'selfResult' : 'managerResult';
      const changed = await tx.performanceGoal.updateMany({ where: { tenantId: actor.tenantId, id: goalId, version: input.expectedVersion }, data: { [field]: input.result.trim(), version: { increment: 1 } } });
      if (!changed.count) throw new ConflictException('Performance goal changed concurrently');
      await this.event(tx, actor, goal.reviewId, side === 'self' ? 'SELF_GOAL_UPDATED' : 'MANAGER_GOAL_UPDATED', { goalId });
      return tx.performanceGoal.findFirstOrThrow({ where: { tenantId: actor.tenantId, id: goalId } });
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }

  async selfSubmit(actor: ActorContext, reviewId: string, input: PerformanceSelfSubmitInput) {
    this.require(actor, 'performance.self_assess');
    return this.prisma.$transaction(async tx => {
      const employee = await this.linkedEmployee(tx, actor);
      const review = await tx.performanceReview.findFirst({ where: { tenantId: actor.tenantId, id: reviewId, employeeId: employee.id }, select: { id: true, status: true, version: true, cycle: { select: { status: true } } } });
      if (!review) throw new NotFoundException('Performance review not found');
      if (review.version !== input.expectedVersion || review.status !== 'DRAFT' || review.cycle.status !== 'OPEN') throw new ConflictException('Review changed or is not open for self assessment');
      const changed = await tx.performanceReview.updateMany({ where: { tenantId: actor.tenantId, id: reviewId, employeeId: employee.id, version: input.expectedVersion, status: 'DRAFT' }, data: { status: 'SELF_SUBMITTED', selfSummary: input.summary.trim(), selfSubmittedAt: new Date(), version: { increment: 1 } } });
      if (!changed.count) throw new ConflictException('Review changed concurrently');
      await this.event(tx, actor, reviewId, 'SELF_SUBMITTED');
      return tx.performanceReview.findFirstOrThrow({ where: { tenantId: actor.tenantId, id: reviewId } });
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }
  async managerSubmit(actor: ActorContext, reviewId: string, input: PerformanceManagerSubmitInput) {
    return this.prisma.$transaction(async tx => {
      const review = await this.managerReview(tx, actor, reviewId);
      if (review.version !== input.expectedVersion || review.status !== 'SELF_SUBMITTED' || review.cycle.status !== 'OPEN') throw new ConflictException('Review is not ready for manager evaluation');
      if (review.employeeId === actor.employeeId) throw new ForbiddenException('Self review is not allowed');
      const changed = await tx.performanceReview.updateMany({ where: { tenantId: actor.tenantId, id: reviewId, managerUserId: actor.userId, version: input.expectedVersion, status: 'SELF_SUBMITTED' }, data: { status: 'MANAGER_SUBMITTED', managerSummary: input.summary.trim(), managerScore: new Prisma.Decimal(input.score), managerSubmittedAt: new Date(), version: { increment: 1 } } });
      if (!changed.count) throw new ConflictException('Review changed concurrently');
      await this.event(tx, actor, reviewId, 'MANAGER_SUBMITTED', { score: input.score });
      return tx.performanceReview.findFirstOrThrow({ where: { tenantId: actor.tenantId, id: reviewId } });
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }
  async respond(actor: ActorContext, reviewId: string, input: PerformanceResponseInput) {
    this.require(actor, 'performance.respond_self');
    if (input.status === 'APPEALED' && (!input.note || input.note.trim().length < 3)) throw new BadRequestException('An appeal reason is required');
    return this.prisma.$transaction(async tx => {
      const employee = await this.linkedEmployee(tx, actor);
      const review = await tx.performanceReview.findFirst({ where: { tenantId: actor.tenantId, id: reviewId, employeeId: employee.id }, select: { id: true, status: true, version: true, cycle: { select: { status: true } } } });
      if (!review) throw new NotFoundException('Performance review not found');
      if (review.version !== input.expectedVersion || review.status !== 'MANAGER_SUBMITTED' || review.cycle.status !== 'OPEN') throw new ConflictException('Review is not awaiting employee response');
      const respondedAt = new Date();
      const changed = await tx.performanceReview.updateMany({ where: { tenantId: actor.tenantId, id: reviewId, employeeId: employee.id, version: input.expectedVersion, status: 'MANAGER_SUBMITTED' }, data: { status: input.status, appealNote: input.status === 'APPEALED' ? input.note!.trim() : null, respondedAt, version: { increment: 1 } } });
      if (!changed.count) throw new ConflictException('Review changed concurrently');
      await this.event(tx, actor, reviewId, input.status, {});
      return tx.performanceReview.findFirstOrThrow({ where: { tenantId: actor.tenantId, id: reviewId } });
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }
  async resolveAppeal(actor: ActorContext, reviewId: string, input: PerformanceAppealResolutionInput) {
    return this.prisma.$transaction(async tx => {
      const review = await this.managerReview(tx, actor, reviewId);
      if (review.version !== input.expectedVersion || review.status !== 'APPEALED' || review.cycle.status !== 'OPEN') throw new ConflictException('Appeal is no longer open for review');
      if (input.outcome === 'REVISED' && (input.score === undefined || !input.summary?.trim())) throw new BadRequestException('A revised appeal requires a new score and manager summary');
      const resolvedAt = new Date();
      const changed = await tx.performanceReview.updateMany({ where: { tenantId: actor.tenantId, id: reviewId, managerUserId: actor.userId, status: 'APPEALED', version: input.expectedVersion }, data: { status: 'APPEAL_RESOLVED', appealOutcome: input.outcome, appealResolutionNote: input.note.trim(), appealResolvedByUserId: actor.userId, appealResolvedAt: resolvedAt, ...(input.outcome === 'REVISED' ? { managerScore: new Prisma.Decimal(input.score!), managerSummary: input.summary!.trim() } : {}), version: { increment: 1 } } });
      if (!changed.count) throw new ConflictException('Appeal changed concurrently');
      await this.event(tx, actor, reviewId, 'APPEAL_RESOLVED', { outcome: input.outcome });
      return tx.performanceReview.findFirstOrThrow({ where: { tenantId: actor.tenantId, id: reviewId } });
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }
  async history(actor: ActorContext, reviewId: string) {
    if (!actor.permissionCodes.includes('performance.read_self') && !actor.permissionCodes.includes('performance.read') && !actor.permissionCodes.includes('performance.review')) throw new ForbiddenException('Performance read permission is required');
    return this.prisma.$transaction(async tx => {
      const employee = actor.employeeId ? await tx.employee.findFirst({ where: { tenantId: actor.tenantId, id: actor.employeeId, userId: actor.userId }, select: { id: true } }) : null;
      let review = employee ? await tx.performanceReview.findFirst({ where: { tenantId: actor.tenantId, id: reviewId, employeeId: employee.id }, select: { id: true } }) : null;
      if (!review && actor.permissionCodes.includes('performance.review')) {
        review = await this.managerReview(tx, actor, reviewId);
      }
      if (!review && actor.permissionCodes.includes('performance.read')) {
        const scope = await this.scopes.where(actor, 'performance.read', tx);
        review = await tx.performanceReview.findFirst({ where: { tenantId: actor.tenantId, id: reviewId, employee: scope }, select: { id: true } });
      }
      if (!review) throw new NotFoundException('Performance review not found');
      return tx.performanceReviewEvent.findMany({ where: { tenantId: actor.tenantId, reviewId }, select: { id: true, eventType: true, createdAt: true, details: true }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] });
    }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
  }
  async detail(actor: ActorContext, reviewId: string) {
    if (!actor.permissionCodes.includes('performance.read_self') && !actor.permissionCodes.includes('performance.read') && !actor.permissionCodes.includes('performance.review')) throw new ForbiddenException('Performance read permission is required');
    return this.prisma.$transaction(async tx => {
      const employee = actor.employeeId ? await tx.employee.findFirst({ where: { tenantId: actor.tenantId, id: actor.employeeId, userId: actor.userId }, select: { id: true } }) : null;
      let visible = employee ? await tx.performanceReview.findFirst({ where: { tenantId: actor.tenantId, id: reviewId, employeeId: employee.id }, select: { id: true } }) : null;
      if (!visible && actor.permissionCodes.includes('performance.review')) {
        visible = await tx.performanceReview.findFirst({ where: { tenantId: actor.tenantId, id: reviewId, managerUserId: actor.userId, employee: { supervisorUserId: actor.userId } }, select: { id: true } });
      }
      if (!visible && actor.permissionCodes.includes('performance.read')) {
        const scope = await this.scopes.where(actor, 'performance.read', tx);
        visible = await tx.performanceReview.findFirst({ where: { tenantId: actor.tenantId, id: reviewId, employee: scope }, select: { id: true } });
      }
      if (!visible) throw new NotFoundException('Performance review not found');
      return tx.performanceReview.findFirstOrThrow({ where: { tenantId: actor.tenantId, id: reviewId }, select: { id: true, status: true, version: true, selfSummary: true, managerSummary: true, managerScore: true, appealNote: true, appealOutcome: true, appealResolutionNote: true, employee: { select: { id: true, employeeNo: true, fullName: true } }, cycle: { select: { id: true, name: true, status: true, startsAt: true, endsAt: true } }, goals: { select: { id: true, title: true, target: true, weight: true, selfResult: true, managerResult: true, version: true } } } });
    }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
  }
}
