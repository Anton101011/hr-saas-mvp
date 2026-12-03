import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@northstar/database';
import { isUUID } from 'class-validator';
import { ActorContext } from '../auth/auth.types';
import { EmployeeScopeService } from '../platform/employee-scope.service';
import { PrismaService } from '../prisma.service';
import { writeLocalizedNotifications } from '../notifications/notification-writer';
import { AssignLearningInput, CancelLearningInput, LearningCourseFeedbackInput, LearningEmployeeQuery, LearningListQuery, LearningPageQuery, UpdateLearningInput, UpdateLearningProgressInput } from './learning.dto';
import { createLearningReminderPlans, normalizeLearningReminderOffsets } from './learning-reminders';
import { recordXapiStatement, learningActivityIri } from './xapi-statements';

type Tx = Prisma.TransactionClient;
const employeeSelect = { id: true, employeeNo: true, fullName: true } as const;
const assignmentSelect = { id: true, title: true, summary: true, dueDate: true, estimatedMinutes: true, status: true, progress: true, completedAt: true, assignedAt: true, version: true, courseVersion: { select: { id: true, courseId: true, version: true, title: true, activities: true, certificateEnabled: true, certificateValidityDays: true, renewalLeadDays: true } }, courseFeedback: { select: { id: true } }, employee: { select: employeeSelect } } as const;
type AssignmentRow = Prisma.LearningAssignmentGetPayload<{ select: typeof assignmentSelect }>;
const publicEmployee = (row: { id: string; employeeNo: string; fullName: string }) => ({ id: row.id, employeeNo: row.employeeNo, fullName: row.fullName });
const publicAssignment = (row: AssignmentRow, includeFeedbackStatus = false) => ({ id: row.id, title: row.title, summary: row.summary, dueDate: row.dueDate?.toISOString().slice(0, 10) ?? null, estimatedMinutes: row.estimatedMinutes, status: row.status, progress: row.progress, courseVersion: row.courseVersion, ...(includeFeedbackStatus ? { feedbackSubmitted: !!row.courseFeedback } : {}), completedAt: row.completedAt?.toISOString() ?? null, assignedAt: row.assignedAt?.toISOString() ?? null, version: row.version, employee: publicEmployee(row.employee) });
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

  private async createCompetencyEvidence(tx: Tx, tenantId: string, assignmentId: string, employeeId: string, courseVersionId: string) {
    const outcomes = await tx.learningCourseCompetency.findMany({ where: { tenantId, courseVersionId }, select: { competencyId: true, targetLevel: true } });
    if (!outcomes.length) return;
    await tx.learningCompetencyEvidence.createMany({ data: outcomes.map(outcome => ({ tenantId, assignmentId, employeeId, courseVersionId, competencyId: outcome.competencyId, targetLevel: outcome.targetLevel })), skipDuplicates: true });
  }

  private async issueCredential(tx: Tx, tenantId: string, assignmentId: string, issuedByUserId: string) {
    const assignment = await tx.learningAssignment.findFirst({ where: { tenantId, id: assignmentId }, select: { id: true, employeeId: true, courseVersionId: true, employee: { select: { employeeNo: true, fullName: true } }, courseVersion: { select: { id: true, title: true, version: true, certificateEnabled: true, certificateValidityDays: true } } } });
    if (!assignment?.courseVersion?.certificateEnabled || !assignment.courseVersionId) return null;
    const existing = await tx.learningCredential.findFirst({ where: { tenantId, assignmentId }, select: { id: true } });
    if (existing) return existing;
    const issuedAt = new Date();
    const expiresAt = assignment.courseVersion.certificateValidityDays ? new Date(issuedAt.getTime() + assignment.courseVersion.certificateValidityDays * 86_400_000) : null;
    const credential = await tx.learningCredential.create({ data: { tenantId, employeeId: assignment.employeeId, courseVersionId: assignment.courseVersion.id, assignmentId, issuedAt, expiresAt, snapshot: { employeeNo: assignment.employee.employeeNo, employeeName: assignment.employee.fullName, courseTitle: assignment.courseVersion.title, courseVersion: assignment.courseVersion.version, issuedAt: issuedAt.toISOString(), expiresAt: expiresAt?.toISOString() ?? null } } });
    await recordXapiStatement(tx, { tenantId, employeeId: assignment.employeeId, verb: 'achieved', verbDisplay: 'achieved', objectId: `urn:uuid:${credential.id}`, objectName: `${assignment.courseVersion.title} certificate`, objectType: 'credential', occurredAt: issuedAt, assignmentId, courseVersionId: assignment.courseVersion.id, ...(expiresAt ? { contextExtensions: { 'https://w3id.org/xapi/comp/contextextensions/expires': expiresAt.toISOString().slice(0, 10) } } : {}) });
    await tx.auditLog.create({ data: { tenantId, actorUserId: issuedByUserId, action: 'learning.credential.issue', resourceType: 'learning_credential', resourceId: credential.id, summary: JSON.stringify({ assignmentId, courseVersionId: assignment.courseVersion.id, expiresAt: expiresAt?.toISOString() ?? null }) } });
    return credential;
  }

  private audit(tx: Tx, actor: ActorContext, action: string, id: string, summary: unknown) {
    return tx.auditLog.create({ data: { tenantId: actor.tenantId, actorUserId: actor.userId, action, resourceType: 'learning_assignment', resourceId: id, summary: JSON.stringify(summary) } });
  }
  private async dueDateWhere(tx: Tx, tenantId: string, dueState?: string): Promise<Prisma.LearningAssignmentWhereInput> {
    if (!dueState) return {};
    const tenant = await tx.tenant.findFirstOrThrow({ where: { id: tenantId }, select: { businessTimeZone: true } });
    const parts = new Intl.DateTimeFormat('en-CA', { timeZone: tenant.businessTimeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date());
    const values = Object.fromEntries(parts.map(part => [part.type, part.value]));
    const today = `${values.year}-${values.month}-${values.day}`;
    const start = new Date(`${today}T00:00:00.000Z`);
    const dueWindowEnd = new Date(start.getTime() + 7 * 86_400_000);
    const active: Prisma.LearningAssignmentWhereInput = { status: { in: ['ASSIGNED', 'IN_PROGRESS'] } };
    if (dueState === 'OVERDUE') return { AND: [active, { dueDate: { lt: start } }] };
    if (dueState === 'DUE_SOON') return { AND: [active, { dueDate: { gte: start, lt: dueWindowEnd } }] };
    if (dueState === 'NO_DUE_DATE') return { AND: [active, { dueDate: null }] };
    throw new BadRequestException('Unknown due date filter');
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
    if (query.orgUnitId !== undefined && !isUUID(query.orgUnitId, '4') || query.positionId !== undefined && !isUUID(query.positionId, '4')) throw new BadRequestException('Organization and position filters must be UUIDs');
    return this.prisma.$transaction(async tx => {
      const scope = await this.scopes.where(actor, 'learning.read');
      const dueDateWhere = await this.dueDateWhere(tx, actor.tenantId, query.dueState);
      const where: Prisma.LearningAssignmentWhereInput = { tenantId: actor.tenantId, employee: { AND: [scope, ...(query.employeeId ? [{ id: query.employeeId }] : []), ...(query.orgUnitId ? [{ orgUnitId: query.orgUnitId }] : []), ...(query.positionId ? [{ positionId: query.positionId }] : [])] }, ...(query.status ? { status: query.status as AssignmentRow['status'] } : {}), ...dueDateWhere };
      const [items, total] = await Promise.all([tx.learningAssignment.findMany({ where, select: assignmentSelect, orderBy: [{ assignedAt: { sort: 'desc', nulls: 'last' } }, { id: 'desc' }], skip, take: pageSize }), tx.learningAssignment.count({ where })]);
      return { items: items.map(item => publicAssignment(item)), page, pageSize, total };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
  }
  async mine(actor: ActorContext, query: LearningListQuery = {}) {
    const { page, pageSize, skip } = pagination(query), employeeId = actor.employeeId;
    if (!employeeId) return { linked: false, items: [], page, pageSize, total: 0 };
    return this.prisma.$transaction(async tx => {
      if (query.status !== undefined && !['ASSIGNED', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED'].includes(query.status)) throw new BadRequestException('Unknown learning status');
      const dueDateWhere = await this.dueDateWhere(tx, actor.tenantId, query.dueState);
      const where: Prisma.LearningAssignmentWhereInput = { tenantId: actor.tenantId, employeeId, ...(query.status ? { status: query.status as AssignmentRow['status'] } : {}), ...dueDateWhere };
      const [items, total] = await Promise.all([tx.learningAssignment.findMany({ where, select: assignmentSelect, orderBy: [{ assignedAt: { sort: 'desc', nulls: 'last' } }, { id: 'desc' }], skip, take: pageSize }), tx.learningAssignment.count({ where })]);
      return { linked: true, items: items.map(item => publicAssignment(item, true)), page, pageSize, total };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
  }
  async mineOne(actor: ActorContext, id: string) {
    if (!actor.employeeId) throw new NotFoundException('Learning assignment not found');
    const row = await this.prisma.learningAssignment.findFirst({
      where: { tenantId: actor.tenantId, id, employeeId: actor.employeeId, employee: { userId: actor.userId, status: { in: ['ACTIVE', 'PENDING_EXIT'] } } },
      select: assignmentSelect,
    });
    if (!row) throw new NotFoundException('Learning assignment not found');
    return publicAssignment(row, true);
  }
  async teamOverview(actor: ActorContext, query: LearningListQuery = {}) {
    if (query.employeeId !== undefined && !isUUID(query.employeeId, '4')) throw new BadRequestException('employeeId must be a UUID');
    if (query.orgUnitId !== undefined && !isUUID(query.orgUnitId, '4') || query.positionId !== undefined && !isUUID(query.positionId, '4')) throw new BadRequestException('Organization and position filters must be UUIDs');
    return this.prisma.$transaction(async tx => {
      const scope = await this.scopes.where(actor, 'learning.read', tx);
      const employee: Prisma.EmployeeWhereInput = { AND: [scope, ...(query.employeeId ? [{ id: query.employeeId }] : []), ...(query.orgUnitId ? [{ orgUnitId: query.orgUnitId }] : []), ...(query.positionId ? [{ positionId: query.positionId }] : [])] };
      const where: Prisma.LearningAssignmentWhereInput = { tenantId: actor.tenantId, employee };
      const overdueWhere: Prisma.LearningAssignmentWhereInput = { ...where, ...await this.dueDateWhere(tx, actor.tenantId, 'OVERDUE') };
      const dueSoonWhere: Prisma.LearningAssignmentWhereInput = { ...where, ...await this.dueDateWhere(tx, actor.tenantId, 'DUE_SOON') };
      const [tenant, counts, overdueAssignments, dueSoonAssignments, overdueItems] = await Promise.all([
        tx.tenant.findFirstOrThrow({ where: { id: actor.tenantId }, select: { businessTimeZone: true } }),
        tx.learningAssignment.groupBy({ by: ['status'], where, _count: { _all: true } }),
        tx.learningAssignment.count({ where: overdueWhere }),
        tx.learningAssignment.count({ where: dueSoonWhere }),
        tx.learningAssignment.findMany({ where: overdueWhere, select: { id: true, title: true, dueDate: true, status: true, employee: { select: employeeSelect }, courseVersion: { select: { title: true } } }, orderBy: [{ dueDate: 'asc' }, { id: 'asc' }], take: 20 }),
      ]);
      const parts = new Intl.DateTimeFormat('en-CA', { timeZone: tenant.businessTimeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date());
      const values = Object.fromEntries(parts.map(part => [part.type, part.value]));
      return { businessDate: `${values.year}-${values.month}-${values.day}`, assignments: Object.fromEntries(counts.map(item => [item.status, item._count._all])), overdueAssignments, dueSoonAssignments, overdueItems: overdueItems.map(item => ({ ...item, dueDate: item.dueDate?.toISOString().slice(0, 10) ?? null })) };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
  }
  async eligibleEmployees(actor: ActorContext, query: LearningEmployeeQuery = {}) {
    if (query.search !== undefined && (typeof query.search !== 'string' || query.search.length > 100)) throw new BadRequestException('search must be at most 100 characters');
    const search = query.search?.trim();
    if (!search) return [];
    return this.prisma.$transaction(async tx => {
      const scope = await this.scopes.where(actor, 'learning.assign');
      const rows = await tx.employee.findMany({ where: { AND: [scope, { tenantId: actor.tenantId, status: { in: ['PRE_ONBOARDING', 'ACTIVE', 'PENDING_EXIT'] }, OR: [{ employeeNo: { contains: search, mode: 'insensitive' } }, { fullName: { contains: search, mode: 'insensitive' } }] }] }, select: employeeSelect, orderBy: [{ employeeNo: 'asc' }, { id: 'asc' }], take: 20 });
      return rows.map(publicEmployee);
    }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
  }
  async assign(actor: ActorContext, input: AssignLearningInput) {
    const date = dueDate(input.dueDate);
    const reminderOffsets = normalizeLearningReminderOffsets(input.reminderOffsets);
    return this.prisma.$transaction(async tx => {
      const scope = await this.scopes.where(actor, 'learning.assign');
      const employee = await tx.employee.findFirst({ where: { AND: [scope, { tenantId: actor.tenantId, id: input.employeeId, status: { in: ['PRE_ONBOARDING', 'ACTIVE', 'PENDING_EXIT'] } }] }, select: { ...employeeSelect, userId: true } });
      if (!employee) throw new NotFoundException('Eligible employee not found');
      const row = await tx.learningAssignment.create({ data: { tenantId: actor.tenantId, employeeId: employee.id, assignedByUserId: actor.userId, title: input.title.trim(), summary: input.summary ?? null, dueDate: date, estimatedMinutes: input.estimatedMinutes ?? null, reminderOffsets, assignedAt: new Date() }, select: assignmentSelect });
      await createLearningReminderPlans(tx, [{ tenantId: actor.tenantId, id: row.id, dueDate: date, reminderOffsets }]);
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
      if (row.status === input.status) return publicAssignment(row, true);
      if (!(row.status === 'ASSIGNED' && input.status === 'IN_PROGRESS' || row.status === 'IN_PROGRESS' && input.status === 'COMPLETED')) throw new ConflictException('Learning status transition is not allowed');
      if (input.status === 'COMPLETED' && row.courseVersion) {
        const activities = Array.isArray(row.courseVersion.activities) ? row.courseVersion.activities.filter((item): item is Prisma.JsonObject => !!item && typeof item === 'object' && !Array.isArray(item)) : [];
        const requiredIds = activities.filter(item => item.required !== false).map(item => item.id).filter((value): value is string => typeof value === 'string');
        const progress = row.progress && typeof row.progress === 'object' && !Array.isArray(row.progress) ? row.progress as Record<string, unknown> : {};
        const completedIds = Array.isArray(progress.completedActivityIds) ? progress.completedActivityIds : [];
        if (requiredIds.some(activityId => !completedIds.includes(activityId))) throw new ConflictException('Complete all required course activities before completing this assignment');
      }
      const completedAt = input.status === 'COMPLETED' ? new Date() : row.completedAt;
      const claimed = await tx.learningAssignment.updateMany({ where: { tenantId: actor.tenantId, id, employeeId: actor.employeeId, version: input.expectedVersion, status: row.status }, data: { status: input.status, version: { increment: 1 }, ...(input.status === 'COMPLETED' ? { completedAt } : {}) } });
      if (!claimed.count) throw new ConflictException('Learning assignment changed concurrently');
      await this.audit(tx, actor, input.status === 'COMPLETED' ? 'learning.complete' : 'learning.start', id, { from: row.status, to: input.status, version: row.version + 1 });
      if (input.status === 'COMPLETED' && row.courseVersion) await recordXapiStatement(tx, { tenantId: actor.tenantId, employeeId: actor.employeeId, verb: 'completed', verbDisplay: 'completed', objectId: row.courseVersion.id, objectName: row.courseVersion.title, objectType: 'course', occurredAt: completedAt!, assignmentId: id, courseVersionId: row.courseVersion.id, result: { completion: true } });
      if (input.status === 'COMPLETED' && row.courseVersion) await this.createCompetencyEvidence(tx, actor.tenantId, id, actor.employeeId, row.courseVersion.id);
      if (input.status === 'COMPLETED') await this.issueCredential(tx, actor.tenantId, id, actor.userId);
      if (input.status === 'COMPLETED') await this.notify(tx, actor.tenantId, row.assignedByUserId, id, 'LEARNING_COMPLETED');
      return publicAssignment({ ...row, status: input.status, completedAt, version: row.version + 1 }, true);
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }
  async updateProgress(actor: ActorContext, id: string, input: UpdateLearningProgressInput, verifiedScormActivityId?: string, scormResult?: { score?: { raw: number; min?: number; max?: number; scaled?: number }; duration?: string; success?: boolean }) {
    return this.prisma.$transaction(async tx => {
      const employeeId = actor.employeeId;
      if (!employeeId || !await tx.employee.findFirst({ where: { tenantId: actor.tenantId, id: employeeId, userId: actor.userId, status: { in: ['ACTIVE', 'PENDING_EXIT'] } }, select: { id: true } })) throw new ForbiddenException('An active linked employee is required');
      const row = await tx.learningAssignment.findFirst({ where: { tenantId: actor.tenantId, id, employeeId }, include: { courseVersion: { select: { activities: true } } } });
      if (!row) throw new NotFoundException('Learning assignment not found');
      if (row.version !== input.expectedVersion || row.status === 'COMPLETED' || row.status === 'CANCELLED') throw new ConflictException('Learning assignment changed; refresh and retry');
      const storedProgress = row.progress && typeof row.progress === 'object' && !Array.isArray(row.progress) ? row.progress as Record<string, unknown> : {};
      const prerequisiteIds = Array.isArray(storedProgress.prerequisiteCourseVersionIds) ? storedProgress.prerequisiteCourseVersionIds.filter((value): value is string => typeof value === 'string') : [];
      if (prerequisiteIds.length) {
        const completedPrerequisites = await tx.learningAssignment.findMany({ where: { tenantId: actor.tenantId, employeeId, courseVersionId: { in: prerequisiteIds }, status: 'COMPLETED' }, select: { courseVersionId: true }, distinct: ['courseVersionId'] });
        if (completedPrerequisites.length !== new Set(prerequisiteIds).size) throw new ConflictException('Complete prerequisite courses before starting this course');
      }
      const activities = Array.isArray(row.courseVersion?.activities) ? row.courseVersion.activities.filter((item): item is Prisma.JsonObject => !!item && typeof item === 'object' && !Array.isArray(item)) : [];
      const validIds = new Set(activities.map(item => item.id).filter((value): value is string => typeof value === 'string'));
      const completedActivityIds = [...new Set(input.completedActivityIds)];
      if (completedActivityIds.some(activityId => !validIds.has(activityId))) throw new BadRequestException('Progress references an unknown course activity');
      const requiredIds = activities.filter(item => item.required !== false).map(item => item.id).filter((value): value is string => typeof value === 'string');
      const activitiesById = new Map(activities.map(activity => [String(activity.id), activity]));
      const previouslyCompleted = new Set(Array.isArray(storedProgress.completedActivityIds) ? storedProgress.completedActivityIds.filter((value): value is string => typeof value === 'string') : []);
      if (activities.some(activity => activity.assetMediaKind === 'scorm12' && typeof activity.id === 'string' && completedActivityIds.includes(activity.id) && !previouslyCompleted.has(activity.id) && activity.id !== verifiedScormActivityId)) throw new ConflictException('SCORM activities can only be completed by the SCORM runtime');
      for (const activityId of requiredIds.filter(value => completedActivityIds.includes(value))) {
        const activity = activitiesById.get(activityId);
        if (typeof activity?.assessmentId === 'string') {
          const passed = await tx.learningAssessmentAttempt.findFirst({ where: { tenantId: actor.tenantId, employeeId, assessmentId: activity.assessmentId, assignmentId: id, passed: true }, select: { id: true } });
          if (!passed) throw new ConflictException('Submit and pass the required assessment before completing this activity');
        }
        if (typeof activity?.surveyId === 'string') {
          const survey = await tx.learningSurvey.findFirst({ where: { tenantId: actor.tenantId, id: activity.surveyId, anonymous: false }, select: { id: true } });
          if (survey && !await tx.learningSurveyResponse.findFirst({ where: { tenantId: actor.tenantId, surveyId: survey.id, employeeId, assignmentId: id }, select: { id: true } })) throw new ConflictException('Submit the required survey for this learning assignment before completing this activity');
        }
      }
      const complete = requiredIds.every(activityId => completedActivityIds.includes(activityId));
      const progress = { completedActivityIds, lastActivityId: input.lastActivityId ?? null, updatedAt: new Date().toISOString() };
      const nextStatus = complete ? 'COMPLETED' : 'IN_PROGRESS';
      const completedAt = complete ? new Date() : null;
      const changed = await tx.learningAssignment.updateMany({ where: { tenantId: actor.tenantId, id, employeeId, version: input.expectedVersion, status: row.status }, data: { progress, status: nextStatus, completedAt, version: { increment: 1 } } });
      if (!changed.count) throw new ConflictException('Learning assignment changed concurrently');
      await this.audit(tx, actor, complete ? 'learning.complete' : 'learning.progress', id, { completedActivityIds, version: input.expectedVersion + 1 });
      if (row.courseVersionId) {
        for (const activityId of completedActivityIds.filter(value => !previouslyCompleted.has(value))) {
          const activity = activitiesById.get(activityId);
          await recordXapiStatement(tx, { tenantId: actor.tenantId, employeeId, verb: 'experienced', verbDisplay: 'experienced', objectId: learningActivityIri(row.courseVersionId, activityId), objectName: typeof activity?.title === 'string' ? activity.title : activityId, objectType: 'learning-activity', occurredAt: new Date(), assignmentId: id, courseVersionId: row.courseVersionId, result: { completion: true, ...(activityId === verifiedScormActivityId && scormResult?.score ? { score: scormResult.score } : {}), ...(activityId === verifiedScormActivityId && scormResult?.duration ? { duration: scormResult.duration } : {}), ...(activityId === verifiedScormActivityId && typeof scormResult?.success === 'boolean' ? { success: scormResult.success } : {}) } });
        }
        if (complete) await recordXapiStatement(tx, { tenantId: actor.tenantId, employeeId, verb: 'completed', verbDisplay: 'completed', objectId: row.courseVersionId, objectName: row.title, objectType: 'course', occurredAt: completedAt!, assignmentId: id, courseVersionId: row.courseVersionId, result: { completion: true } });
      }
      if (complete && row.courseVersionId) await this.createCompetencyEvidence(tx, actor.tenantId, id, employeeId, row.courseVersionId);
      if (complete) await this.issueCredential(tx, actor.tenantId, id, actor.userId);
      if (complete) await this.notify(tx, actor.tenantId, row.assignedByUserId, id, 'LEARNING_COMPLETED');
      const updated = await tx.learningAssignment.findFirstOrThrow({ where: { tenantId: actor.tenantId, id }, select: assignmentSelect });
      return publicAssignment(updated, true);
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }
  async submitCourseFeedback(actor: ActorContext, id: string, input: LearningCourseFeedbackInput) {
    return this.prisma.$transaction(async tx => {
      const employeeId = actor.employeeId;
      if (!employeeId || !await tx.employee.findFirst({ where: { tenantId: actor.tenantId, id: employeeId, userId: actor.userId, status: { in: ['ACTIVE', 'PENDING_EXIT'] } }, select: { id: true } })) throw new ForbiddenException('An active linked employee is required');
      const assignment = await tx.learningAssignment.findFirst({ where: { tenantId: actor.tenantId, id, employeeId }, select: { id: true, courseVersionId: true, status: true } });
      if (!assignment) throw new NotFoundException('Learning assignment not found');
      if (assignment.status !== 'COMPLETED' || !assignment.courseVersionId) throw new ConflictException('Feedback is available after completing a course assignment');
      const existing = await tx.learningCourseFeedback.findFirst({ where: { tenantId: actor.tenantId, assignmentId: id }, select: { id: true } });
      if (existing) throw new ConflictException('Feedback has already been submitted for this assignment');
      const feedback = await tx.learningCourseFeedback.create({ data: { tenantId: actor.tenantId, employeeId, courseVersionId: assignment.courseVersionId, assignmentId: id, rating: input.rating, comments: input.comments?.trim() || null }, select: { submittedAt: true } });
      await tx.auditLog.create({ data: { tenantId: actor.tenantId, actorUserId: actor.userId, action: 'learning.course_feedback.submit', resourceType: 'learning_assignment', resourceId: id, summary: JSON.stringify({ courseVersionId: assignment.courseVersionId, rating: input.rating }) } });
      return { submitted: true, submittedAt: feedback.submittedAt.toISOString() };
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
