import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { DataScope, Prisma, TrainingCourseStatus, TrainingParticipationStatus } from '@northstar/database';
import { ActorContext } from '../auth/auth.types';
import { rolesForPermission } from '../platform/authorization-policy';
import { PrismaService } from '../prisma.service';
import { CreateTrainingCourseInput, CreateTrainingSessionInput, RecordTrainingAttendanceInput, TrainingFeedbackInput, UpdateTrainingCourseInput, UpdateTrainingSessionInput } from './training.dto';

type Tx = Prisma.TransactionClient;
const sessionSelect = { id: true, startsAt: true, endsAt: true, location: true, capacity: true, status: true, version: true, course: { select: { id: true, title: true, description: true, status: true } }, _count: { select: { participants: { where: { status: { in: ['ENROLLED', 'ATTENDED'] } } } } } } satisfies Prisma.TrainingSessionSelect;
@Injectable()
export class TrainingService {
  constructor(private readonly prisma: PrismaService) {}

  private require(actor: ActorContext, permission: string) {
    if (!actor.permissionCodes.includes(permission)) throw new ForbiddenException(`${permission} is required`);
  }
  private requireManager(actor: ActorContext, permission: 'training.manage' | 'training.attendance_manage') {
    if (!rolesForPermission(actor.roles, permission).some(role => role.dataScope === DataScope.TENANT)) throw new ForbiddenException(`Tenant-wide ${permission} is required`);
  }
  private async audit(tx: Tx, actor: ActorContext, action: string, resourceType: string, id: string, summary: object) {
    await tx.auditLog.create({ data: { tenantId: actor.tenantId, actorUserId: actor.userId, action, resourceType, resourceId: id, summary: JSON.stringify(summary) } });
  }

  async list(actor: ActorContext) {
    this.require(actor, 'training.read');
    const canManage = rolesForPermission(actor.roles, 'training.manage').some(role => role.dataScope === DataScope.TENANT);
    const employeeId = actor.employeeId;
    const sessions = await this.prisma.trainingSession.findMany({ where: { tenantId: actor.tenantId, ...(canManage ? {} : { OR: [{ status: 'SCHEDULED', course: { status: TrainingCourseStatus.PUBLISHED } }, ...(employeeId ? [{ participants: { some: { employeeId } } }] : [])] }) }, select: sessionSelect, orderBy: [{ startsAt: 'asc' }, { id: 'asc' }], take: 100 });
    const participations = actor.employeeId ? await this.prisma.trainingParticipation.findMany({ where: { tenantId: actor.tenantId, employeeId: actor.employeeId, sessionId: { in: sessions.map(session => session.id) } }, select: { id: true, sessionId: true, status: true, version: true, feedback: { select: { id: true } } } }) : [];
    const bySession = new Map(participations.map(item => [item.sessionId, item]));
    return sessions.map(session => ({ ...session, myParticipation: bySession.get(session.id) ?? null }));
  }

  async createCourse(actor: ActorContext, input: CreateTrainingCourseInput) {
    this.requireManager(actor, 'training.manage');
    const title = input.title.trim();
    if (!title) throw new BadRequestException('Course title is required');
    return this.prisma.$transaction(async tx => {
      const course = await tx.trainingCourse.create({ data: { tenantId: actor.tenantId, createdByUserId: actor.userId, title, description: input.description?.trim() || null } });
      await this.audit(tx, actor, 'training.course.create', 'training_course', course.id, { version: course.version });
      return course;
    });
  }

  async updateCourse(actor: ActorContext, id: string, input: UpdateTrainingCourseInput) {
    this.requireManager(actor, 'training.manage');
    return this.prisma.$transaction(async tx => {
      const course = await tx.trainingCourse.findFirst({ where: { tenantId: actor.tenantId, id }, select: { id: true, version: true, status: true } });
      if (!course) throw new NotFoundException('Training course not found');
      if (course.version !== input.expectedVersion || course.status === 'ARCHIVED') throw new ConflictException('Training course changed; refresh and retry');
      const changed = await tx.trainingCourse.updateMany({ where: { tenantId: actor.tenantId, id, version: input.expectedVersion }, data: { status: input.status, version: { increment: 1 } } });
      if (!changed.count) throw new ConflictException('Training course changed concurrently');
      await this.audit(tx, actor, 'training.course.update', 'training_course', id, { status: input.status, version: input.expectedVersion + 1 });
      return tx.trainingCourse.findFirstOrThrow({ where: { tenantId: actor.tenantId, id } });
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }

  async createSession(actor: ActorContext, courseId: string, input: CreateTrainingSessionInput) {
    this.requireManager(actor, 'training.manage');
    const startsAt = new Date(input.startsAt), endsAt = new Date(input.endsAt);
    if (!Number.isFinite(startsAt.getTime()) || !Number.isFinite(endsAt.getTime()) || endsAt <= startsAt) throw new BadRequestException('Training session end must be after its start');
    return this.prisma.$transaction(async tx => {
      const course = await tx.trainingCourse.findFirst({ where: { tenantId: actor.tenantId, id: courseId, status: 'PUBLISHED' }, select: { id: true } });
      if (!course) throw new NotFoundException('Published training course not found');
      const session = await tx.trainingSession.create({ data: { tenantId: actor.tenantId, courseId, createdByUserId: actor.userId, startsAt, endsAt, location: input.location?.trim() || null, capacity: input.capacity ?? null }, select: sessionSelect });
      await this.audit(tx, actor, 'training.session.create', 'training_session', session.id, { courseId, version: session.version });
      return session;
    });
  }

  async enroll(actor: ActorContext, sessionId: string) {
    this.require(actor, 'training.enroll_self');
    if (!actor.employeeId) throw new NotFoundException('Employee binding not found');
    const employeeId = actor.employeeId;
    try {
      return await this.prisma.$transaction(async tx => {
        const employee = await tx.employee.findFirst({ where: { tenantId: actor.tenantId, id: employeeId, userId: actor.userId, status: { in: ['ACTIVE', 'PENDING_EXIT'] } }, select: { id: true } });
        if (!employee) throw new NotFoundException('Employee binding not found');
        const session = await tx.trainingSession.findFirst({ where: { tenantId: actor.tenantId, id: sessionId }, select: { id: true, startsAt: true, capacity: true, status: true, course: { select: { status: true } } } });
        if (!session || session.status !== 'SCHEDULED' || session.course.status !== 'PUBLISHED') throw new NotFoundException('Open training session not found');
        if (session.startsAt <= new Date()) throw new ConflictException('Enrollment is closed after the session starts');
        const existing = await tx.trainingParticipation.findFirst({ where: { tenantId: actor.tenantId, sessionId, employeeId: employee.id }, select: { id: true, status: true } });
        if (existing && existing.status !== 'CANCELLED') throw new ConflictException('Employee is already enrolled');
        const enrolledCount = await tx.trainingParticipation.count({ where: { tenantId: actor.tenantId, sessionId, status: { in: ['ENROLLED', 'ATTENDED'] } } });
        if (session.capacity !== null && enrolledCount >= session.capacity) throw new ConflictException('Training session is full');
        const participation = existing
          ? await tx.trainingParticipation.update({ where: { id: existing.id }, data: { status: 'ENROLLED', enrolledAt: new Date(), version: { increment: 1 }, recordedAt: null, recordedByUserId: null } })
          : await tx.trainingParticipation.create({ data: { tenantId: actor.tenantId, sessionId, employeeId: employee.id, enrolledByUserId: actor.userId } });
        await this.audit(tx, actor, 'training.enroll', 'training_participation', participation.id, { sessionId, version: participation.version });
        return participation;
      }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && ['P2002', 'P2034'].includes(error.code)) throw new ConflictException('Training session changed concurrently');
      throw error;
    }
  }

  async updateSession(actor: ActorContext, id: string, input: UpdateTrainingSessionInput) {
    this.requireManager(actor, 'training.manage');
    return this.prisma.$transaction(async tx => {
      const session = await tx.trainingSession.findFirst({ where: { tenantId: actor.tenantId, id }, select: { id: true, status: true, version: true, endsAt: true } });
      if (!session) throw new NotFoundException('Training session not found');
      if (session.version !== input.expectedVersion || session.status !== 'SCHEDULED') throw new ConflictException('Training session changed; refresh and retry');
      if (input.status === 'COMPLETED' && session.endsAt > new Date()) throw new ConflictException('A session cannot be completed before its scheduled end');
      const changed = await tx.trainingSession.updateMany({ where: { tenantId: actor.tenantId, id, status: 'SCHEDULED', version: input.expectedVersion }, data: { status: input.status, version: { increment: 1 } } });
      if (!changed.count) throw new ConflictException('Training session changed concurrently');
      await this.audit(tx, actor, 'training.session.update', 'training_session', id, { status: input.status, version: input.expectedVersion + 1 });
      return tx.trainingSession.findFirstOrThrow({ where: { tenantId: actor.tenantId, id }, select: sessionSelect });
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }

  async listParticipants(actor: ActorContext, sessionId: string) {
    this.requireManager(actor, 'training.attendance_manage');
    const session = await this.prisma.trainingSession.findFirst({ where: { tenantId: actor.tenantId, id: sessionId }, select: { id: true } });
    if (!session) throw new NotFoundException('Training session not found');
    return this.prisma.trainingParticipation.findMany({ where: { tenantId: actor.tenantId, sessionId }, select: { id: true, status: true, version: true, employee: { select: { id: true, employeeNo: true, fullName: true } } }, orderBy: [{ enrolledAt: 'asc' }, { id: 'asc' }], take: 500 });
  }

  async recordAttendance(actor: ActorContext, participationId: string, input: RecordTrainingAttendanceInput) {
    this.requireManager(actor, 'training.attendance_manage');
    return this.prisma.$transaction(async tx => {
      const participation = await tx.trainingParticipation.findFirst({ where: { tenantId: actor.tenantId, id: participationId }, select: { id: true, status: true, version: true, session: { select: { status: true } } } });
      if (!participation) throw new NotFoundException('Training participation not found');
      if (participation.session.status !== 'COMPLETED') throw new ConflictException('Attendance can be recorded after the session is completed');
      if (participation.version !== input.expectedVersion || participation.status !== TrainingParticipationStatus.ENROLLED) throw new ConflictException('Training participation changed; refresh and retry');
      const recordedAt = new Date();
      const changed = await tx.trainingParticipation.updateMany({ where: { tenantId: actor.tenantId, id: participationId, status: 'ENROLLED', version: input.expectedVersion }, data: { status: input.status, recordedAt, recordedByUserId: actor.userId, version: { increment: 1 } } });
      if (!changed.count) throw new ConflictException('Training participation changed concurrently');
      await this.audit(tx, actor, 'training.attendance.record', 'training_participation', participationId, { status: input.status, version: input.expectedVersion + 1 });
      return tx.trainingParticipation.findFirstOrThrow({ where: { tenantId: actor.tenantId, id: participationId } });
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }

  async submitFeedback(actor: ActorContext, sessionId: string, input: TrainingFeedbackInput) {
    this.require(actor, 'training.feedback_self');
    if (!actor.employeeId) throw new NotFoundException('Employee binding not found');
    const employeeId = actor.employeeId;
    return this.prisma.$transaction(async tx => {
      const employee = await tx.employee.findFirst({ where: { tenantId: actor.tenantId, id: employeeId, userId: actor.userId, status: { in: ['ACTIVE', 'PENDING_EXIT'] } }, select: { id: true } });
      if (!employee) throw new NotFoundException('Employee binding not found');
      const participation = await tx.trainingParticipation.findFirst({ where: { tenantId: actor.tenantId, sessionId, employeeId: employee.id, status: 'ATTENDED', session: { status: 'COMPLETED' } }, select: { id: true } });
      if (!participation) throw new ConflictException('Feedback is available after attendance is recorded and the session is completed');
      const feedback = await tx.trainingFeedback.create({ data: { tenantId: actor.tenantId, participationId: participation.id, sessionId, employeeId: employee.id, rating: input.rating, comments: input.comments?.trim() || null } });
      await this.audit(tx, actor, 'training.feedback.submit', 'training_feedback', feedback.id, { sessionId });
      return { id: feedback.id, rating: feedback.rating, submittedAt: feedback.submittedAt };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable }).catch(error => {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') throw new ConflictException('Feedback has already been submitted');
      throw error;
    });
  }

  async listFeedback(actor: ActorContext, sessionId: string) {
    this.requireManager(actor, 'training.manage');
    return this.prisma.$transaction(async tx => {
      const session = await tx.trainingSession.findFirst({ where: { tenantId: actor.tenantId, id: sessionId }, select: { id: true } });
      if (!session) throw new NotFoundException('Training session not found');
      const items = await tx.trainingFeedback.findMany({ where: { tenantId: actor.tenantId, sessionId }, select: { id: true, rating: true, comments: true, submittedAt: true, employee: { select: { employeeNo: true, fullName: true } } }, orderBy: [{ submittedAt: 'desc' }, { id: 'desc' }], take: 500 });
      await this.audit(tx, actor, 'training.feedback.read', 'training_session', sessionId, { resultCount: items.length });
      return items;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
  }
}
