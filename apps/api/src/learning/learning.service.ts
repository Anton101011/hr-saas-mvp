import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@northstar/database';
import { isUUID } from 'class-validator';
import { ActorContext } from '../auth/auth.types';
import { EmployeeScopeService } from '../platform/employee-scope.service';
import { PrismaService } from '../prisma.service';
import { writeLocalizedNotifications } from '../notifications/notification-writer';
import { AssignLearningInput, CancelLearningInput, LearningEmployeeQuery, LearningListQuery, LearningPageQuery, UpdateLearningInput } from './learning.dto';

type Tx = Prisma.TransactionClient;
const employeeSelect = { id: true, employeeNo: true, fullName: true } as const;
const assignmentSelect = { id: true, title: true, summary: true, dueDate: true, estimatedMinutes: true, status: true, completedAt: true, assignedAt: true, version: true, employee: { select: employeeSelect } } as const;
type AssignmentRow = Prisma.LearningAssignmentGetPayload<{ select: typeof assignmentSelect }>;
const publicEmployee = (row: { id: string; employeeNo: string; fullName: string }) => ({ id: row.id, employeeNo: row.employeeNo, fullName: row.fullName });
const publicAssignment = (row: AssignmentRow) => ({ id: row.id, title: row.title, summary: row.summary, dueDate: row.dueDate?.toISOString().slice(0, 10) ?? null, estimatedMinutes: row.estimatedMinutes, status: row.status, completedAt: row.completedAt?.toISOString() ?? null, assignedAt: row.assignedAt?.toISOString() ?? null, version: row.version, employee: publicEmployee(row.employee) });
function pagination(query: LearningPageQuery) {
  const integer = (value: unknown, fallback: number) => value === undefined ? fallback : typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : NaN;
  const page = integer(query.page, 1), pageSize = integer(query.pageSize, 20), skip = (page - 1) * pageSize;
  if (!Number.isSafeInteger(page) || page < 1 || !Number.isInteger(pageSize) || pageSize < 1 || pageSize > 100 || !Number.isSafeInteger(skip) || skip > 2147483647) throw new BadRequestException('Invalid pagination');
  return { page, pageSize, skip };
}
function dueDate(value: string | null | undefined): Date | null {
  if (value == null) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new BadRequestException('dueDate must be YYYY-MM-DD');
  const date = new Date(`${value}T00:00:00.000Z`);
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== value) throw new BadRequestException('Invalid due date');
  return date;
}

@Injectable()
export class LearningService {
  constructor(private readonly prisma: PrismaService, private readonly scopes: EmployeeScopeService) {}

  private audit(tx: Tx, actor: ActorContext, action: string, id: string, summary: unknown) {
    return tx.auditLog.create({ data: { tenantId: actor.tenantId, actorUserId: actor.userId, action, resourceType: 'learning_assignment', resourceId: id, summary: JSON.stringify(summary) } });
  }
  private async notify(tx: Tx, tenantId: string, recipientUserId: string | null, id: string, eventType: string) {
    if (!recipientUserId) return;
    const user = await tx.user.findFirst({ where: { tenantId, id: recipientUserId, status: 'ACTIVE', OR: [{ employee: null }, { employee: { status: { notIn: ['SUSPENDED', 'SEPARATED', 'CANCELLED'] } } }] }, select: { id: true } });
    if (user) await writeLocalizedNotifications(tx, [{ tenantId, recipientUserId: user.id, eventType, businessType: 'LEARNING_ASSIGNMENT', businessId: id }]);
  }
  async list(actor: ActorContext, query: LearningListQuery = {}) {
    const { page, pageSize, skip } = pagination(query);
    if (query.status !== undefined && !['ASSIGNED', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED'].includes(query.status)) throw new BadRequestException('Unknown learning status');
    if (query.employeeId !== undefined && !isUUID(query.employeeId, '4')) throw new BadRequestException('employeeId must be a UUID');
    return this.prisma.$transaction(async tx => {
      const scope = await this.scopes.where(actor, 'learning.read');
      const where: Prisma.LearningAssignmentWhereInput = { tenantId: actor.tenantId, employee: { AND: [scope, ...(query.employeeId ? [{ id: query.employeeId }] : [])] }, ...(query.status ? { status: query.status as AssignmentRow['status'] } : {}) };
      const [items, total] = await Promise.all([tx.learningAssignment.findMany({ where, select: assignmentSelect, orderBy: [{ assignedAt: { sort: 'desc', nulls: 'last' } }, { id: 'desc' }], skip, take: pageSize }), tx.learningAssignment.count({ where })]);
      return { items: items.map(publicAssignment), page, pageSize, total };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
  }
  async mine(actor: ActorContext, query: LearningPageQuery = {}) {
    const { page, pageSize, skip } = pagination(query), employeeId = actor.employeeId;
    if (!employeeId) return { linked: false, items: [], page, pageSize, total: 0 };
    return this.prisma.$transaction(async tx => {
      const where = { tenantId: actor.tenantId, employeeId };
      const [items, total] = await Promise.all([tx.learningAssignment.findMany({ where, select: assignmentSelect, orderBy: [{ assignedAt: { sort: 'desc', nulls: 'last' } }, { id: 'desc' }], skip, take: pageSize }), tx.learningAssignment.count({ where })]);
      return { linked: true, items: items.map(publicAssignment), page, pageSize, total };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
  }
  async eligibleEmployees(actor: ActorContext, query: LearningEmployeeQuery = {}) {
    if (query.search !== undefined && (typeof query.search !== 'string' || query.search.length > 100)) throw new BadRequestException('search must be at most 100 characters');
    const search = query.search?.trim();
    if (!search) return [];
    return this.prisma.$transaction(async tx => {
      const scope = await this.scopes.where(actor, 'learning.assign');
      const rows = await tx.employee.findMany({ where: { AND: [scope, { tenantId: actor.tenantId, status: { in: ['ACTIVE', 'PENDING_EXIT'] }, OR: [{ employeeNo: { contains: search, mode: 'insensitive' } }, { fullName: { contains: search, mode: 'insensitive' } }] }] }, select: employeeSelect, orderBy: [{ employeeNo: 'asc' }, { id: 'asc' }], take: 20 });
      return rows.map(publicEmployee);
    }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
  }
  async assign(actor: ActorContext, input: AssignLearningInput) {
    const date = dueDate(input.dueDate);
    return this.prisma.$transaction(async tx => {
      const scope = await this.scopes.where(actor, 'learning.assign');
      const employee = await tx.employee.findFirst({ where: { AND: [scope, { tenantId: actor.tenantId, id: input.employeeId, status: { in: ['ACTIVE', 'PENDING_EXIT'] } }] }, select: { ...employeeSelect, userId: true } });
      if (!employee) throw new NotFoundException('Eligible employee not found');
      const row = await tx.learningAssignment.create({ data: { tenantId: actor.tenantId, employeeId: employee.id, assignedByUserId: actor.userId, title: input.title.trim(), summary: input.summary ?? null, dueDate: date, estimatedMinutes: input.estimatedMinutes ?? null, assignedAt: new Date() }, select: assignmentSelect });
      await this.audit(tx, actor, 'learning.assign', row.id, { employeeId: employee.id, version: row.version });
      await this.notify(tx, actor.tenantId, employee.userId, row.id, 'LEARNING_ASSIGNED');
      return publicAssignment(row);
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }
  async updateSelf(actor: ActorContext, id: string, input: UpdateLearningInput) {
    return this.prisma.$transaction(async tx => {
      if (!actor.employeeId || !await tx.employee.findFirst({ where: { tenantId: actor.tenantId, id: actor.employeeId, userId: actor.userId, status: { in: ['ACTIVE', 'PENDING_EXIT'] } }, select: { id: true } })) throw new ForbiddenException('An active linked employee is required');
      const row = await tx.learningAssignment.findFirst({ where: { tenantId: actor.tenantId, id, employeeId: actor.employeeId }, select: { ...assignmentSelect, assignedByUserId: true } });
      if (!row) throw new NotFoundException('Learning assignment not found');
      if (row.version !== input.expectedVersion) throw new ConflictException('Learning assignment changed; refresh and retry');
      if (row.status === input.status) return publicAssignment(row);
      if (!(row.status === 'ASSIGNED' && input.status === 'IN_PROGRESS' || row.status === 'IN_PROGRESS' && input.status === 'COMPLETED')) throw new ConflictException('Learning status transition is not allowed');
      const completedAt = input.status === 'COMPLETED' ? new Date() : row.completedAt;
      const claimed = await tx.learningAssignment.updateMany({ where: { tenantId: actor.tenantId, id, employeeId: actor.employeeId, version: input.expectedVersion, status: row.status }, data: { status: input.status, version: { increment: 1 }, ...(input.status === 'COMPLETED' ? { completedAt } : {}) } });
      if (!claimed.count) throw new ConflictException('Learning assignment changed concurrently');
      await this.audit(tx, actor, input.status === 'COMPLETED' ? 'learning.complete' : 'learning.start', id, { from: row.status, to: input.status, version: row.version + 1 });
      if (input.status === 'COMPLETED') await this.notify(tx, actor.tenantId, row.assignedByUserId, id, 'LEARNING_COMPLETED');
      return publicAssignment({ ...row, status: input.status, completedAt, version: row.version + 1 });
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }
  async cancel(actor: ActorContext, id: string, input: CancelLearningInput) {
    return this.prisma.$transaction(async tx => {
      const scope = await this.scopes.where(actor, 'learning.assign');
      const row = await tx.learningAssignment.findFirst({ where: { tenantId: actor.tenantId, id, employee: scope }, select: { ...assignmentSelect, employee: { select: { ...employeeSelect, userId: true } } } });
      if (!row) throw new NotFoundException('Learning assignment not found');
      if (row.version !== input.expectedVersion) throw new ConflictException('Learning assignment changed; refresh and retry');
      if (!['ASSIGNED', 'IN_PROGRESS'].includes(row.status)) throw new ConflictException('Only unfinished assignments may be cancelled');
      const claimed = await tx.learningAssignment.updateMany({ where: { tenantId: actor.tenantId, id, version: input.expectedVersion, status: row.status }, data: { status: 'CANCELLED', version: { increment: 1 } } });
      if (!claimed.count) throw new ConflictException('Learning assignment changed concurrently');
      await this.audit(tx, actor, 'learning.cancel', id, { from: row.status, version: row.version + 1 });
      await this.notify(tx, actor.tenantId, row.employee.userId, id, 'LEARNING_CANCELLED');
      return publicAssignment({ ...row, status: 'CANCELLED', version: row.version + 1 });
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }
}
