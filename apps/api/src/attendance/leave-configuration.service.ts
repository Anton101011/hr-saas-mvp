import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@northstar/database';
import { ActorContext } from '../auth/auth.types';
import { rolesForPermission } from '../platform/authorization-policy';
import { PrismaService } from '../prisma.service';
import { validateBusinessTimeZone } from './attendance-time';

type CalendarInput = {
  code: string;
  name: string;
  effectiveFrom: string;
  timeZone: string;
  workWeekDays: number[];
  dayStart: string;
  dayEnd: string;
  breakStart?: string;
  breakEnd?: string;
  holidays: { date: string; name: string }[];
};
type CalendarVersionInput = Omit<CalendarInput, 'code' | 'name'>;
type LeavePolicyInput = {
  leaveTypeId: string;
  calendarVersionId: string;
  scopeType: 'TENANT' | 'ORG_UNIT' | 'POSITION';
  orgUnitId?: string;
  positionId?: string;
  effectiveFrom: string;
  effectiveTo?: string;
  unit: 'WORKDAY' | 'HALF_DAY' | 'HOUR';
  minimumNoticeMinutes: number;
  maximumConsecutiveUnits?: number;
  allowOverlap: boolean;
  requireSufficientBalance: boolean;
};
type LeavePolicyDraftPatch = Omit<Partial<LeavePolicyInput>, 'orgUnitId' | 'positionId' | 'effectiveTo' | 'maximumConsecutiveUnits'> & {
  orgUnitId?: string | null;
  positionId?: string | null;
  effectiveTo?: string | null;
  maximumConsecutiveUnits?: number | null;
};
type Tx = Prisma.TransactionClient;

function date(value: string, field: string): Date {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new BadRequestException(`${field} must be a valid YYYY-MM-DD date`);
  const parsed = new Date(`${value}T00:00:00.000Z`);
  if (!Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value) throw new BadRequestException(`${field} must be a valid YYYY-MM-DD date`);
  return parsed;
}

function validateCalendar(input: CalendarInput) {
  const timeZone = validateBusinessTimeZone(input.timeZone);
  if (!input.workWeekDays.length || new Set(input.workWeekDays).size !== input.workWeekDays.length || input.workWeekDays.some(day => !Number.isInteger(day) || day < 0 || day > 6)) throw new BadRequestException('Work days must be unique weekdays from 0 to 6');
  const clock = (value: string) => /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
  if (!clock(input.dayStart) || !clock(input.dayEnd) || input.dayStart >= input.dayEnd) throw new BadRequestException('Workday start and end must be valid and ordered HH:MM times');
  if ((input.breakStart === undefined) !== (input.breakEnd === undefined) || (input.breakStart && input.breakEnd && (!clock(input.breakStart) || !clock(input.breakEnd) || input.breakStart < input.dayStart || input.breakStart >= input.breakEnd || input.breakEnd > input.dayEnd))) throw new BadRequestException('Break must be a valid interval inside the workday');
  const effectiveFrom = date(input.effectiveFrom, 'effectiveFrom');
  const holidays = input.holidays.map(holiday => ({ date: date(holiday.date, 'holiday.date'), name: holiday.name.trim() }));
  if (new Set(holidays.map(holiday => holiday.date.toISOString())).size !== holidays.length) throw new BadRequestException('Calendar holidays must have unique dates');
  if (holidays.some(holiday => !holiday.name || holiday.name.length > 120)) throw new BadRequestException('Holiday names must contain 1 to 120 characters');
  return { effectiveFrom, timeZone, holidays };
}

@Injectable()
export class LeaveConfigurationService {
  constructor(private readonly prisma: PrismaService) {}

  private requireTenantAdmin(actor: ActorContext) {
    if (!rolesForPermission(actor.roles, 'organization.update').some(role => role.dataScope === 'TENANT')) throw new ForbiddenException('Tenant-wide organization.update is required');
  }

  private audit(tx: Tx, actor: ActorContext, action: string, resourceType: string, resourceId: string, summary: unknown) {
    return tx.auditLog.create({ data: { tenantId: actor.tenantId, actorUserId: actor.userId, action, resourceType, resourceId, summary: JSON.stringify(summary) } });
  }

  async createCalendar(actor: ActorContext, input: CalendarInput) {
    this.requireTenantAdmin(actor);
    const normalized = validateCalendar(input);
    return this.prisma.$transaction(async (tx) => {
      const calendar = await tx.workCalendar.create({ data: { tenantId: actor.tenantId, code: input.code.trim(), name: input.name.trim() } });
      const version = await tx.workCalendarVersion.create({ data: {
        tenantId: actor.tenantId, calendarId: calendar.id, version: 1, status: 'DRAFT', effectiveFrom: normalized.effectiveFrom,
        timeZone: normalized.timeZone, workWeekDays: input.workWeekDays, dayStart: input.dayStart, dayEnd: input.dayEnd,
        breakStart: input.breakStart ?? null, breakEnd: input.breakEnd ?? null, createdByUserId: actor.userId,
      } });
      if (normalized.holidays.length) await tx.workCalendarHoliday.createMany({ data: normalized.holidays.map(holiday => ({ tenantId: actor.tenantId, calendarVersionId: version.id, ...holiday })) });
      await this.audit(tx, actor, 'attendance.calendar.create', 'work_calendar', calendar.id, { version: version.version, status: version.status });
      return { ...calendar, versions: [{ ...version, holidays: normalized.holidays }] };
    }, { isolationLevel: 'Serializable' });
  }

  async listCalendars(actor: ActorContext) {
    this.requireTenantAdmin(actor);
    return this.prisma.workCalendar.findMany({ where: { tenantId: actor.tenantId }, include: { versions: { orderBy: { version: 'desc' }, include: { holidays: { orderBy: { date: 'asc' } } } } }, orderBy: [{ code: 'asc' }, { id: 'asc' }] });
  }

  async createCalendarVersion(actor: ActorContext, calendarId: string, input: CalendarVersionInput) {
    this.requireTenantAdmin(actor);
    const normalized = validateCalendar({ code: 'VERSION', name: 'Version', ...input });
    return this.prisma.$transaction(async (tx) => {
      const calendar = await tx.workCalendar.findFirst({ where: { tenantId: actor.tenantId, id: calendarId, active: true }, select: { id: true } });
      if (!calendar) throw new NotFoundException('Work calendar not found');
      const versions = await tx.workCalendarVersion.findMany({ where: { tenantId: actor.tenantId, calendarId }, select: { version: true } });
      const versionNumber = Math.max(0, ...versions.map(row => row.version)) + 1;
      const version = await tx.workCalendarVersion.create({ data: {
        tenantId: actor.tenantId, calendarId, version: versionNumber, status: 'DRAFT', effectiveFrom: normalized.effectiveFrom,
        timeZone: normalized.timeZone, workWeekDays: input.workWeekDays, dayStart: input.dayStart, dayEnd: input.dayEnd,
        breakStart: input.breakStart ?? null, breakEnd: input.breakEnd ?? null, createdByUserId: actor.userId,
      } });
      if (normalized.holidays.length) await tx.workCalendarHoliday.createMany({ data: normalized.holidays.map(holiday => ({ tenantId: actor.tenantId, calendarVersionId: version.id, ...holiday })) });
      await this.audit(tx, actor, 'attendance.calendar.version.create', 'work_calendar', calendarId, { version: versionNumber, effectiveFrom: input.effectiveFrom });
      return { ...version, holidays: normalized.holidays };
    }, { isolationLevel: 'Serializable' });
  }

  async updateCalendarVersionDraft(actor: ActorContext, calendarId: string, versionId: string, expectedRevision: number, input: CalendarVersionInput) {
    this.requireTenantAdmin(actor);
    const normalized = validateCalendar({ code: 'VERSION', name: 'Version', ...input });
    return this.prisma.$transaction(async (tx) => {
      const draft = await tx.workCalendarVersion.findFirst({ where: { tenantId: actor.tenantId, calendarId, id: versionId, revision: expectedRevision, status: 'DRAFT' }, select: { id: true } });
      if (!draft) throw new ConflictException('Calendar draft changed or is unavailable; refresh and retry');
      const claimed = await tx.workCalendarVersion.updateMany({ where: { tenantId: actor.tenantId, calendarId, id: versionId, revision: expectedRevision, status: 'DRAFT' }, data: {
        effectiveFrom: normalized.effectiveFrom, timeZone: normalized.timeZone, workWeekDays: input.workWeekDays,
        dayStart: input.dayStart, dayEnd: input.dayEnd, breakStart: input.breakStart ?? null, breakEnd: input.breakEnd ?? null,
        revision: { increment: 1 },
      } });
      if (!claimed.count) throw new ConflictException('Calendar draft changed; refresh and retry');
      await tx.workCalendarHoliday.deleteMany({ where: { tenantId: actor.tenantId, calendarVersionId: versionId } });
      if (normalized.holidays.length) await tx.workCalendarHoliday.createMany({ data: normalized.holidays.map(holiday => ({ tenantId: actor.tenantId, calendarVersionId: versionId, ...holiday })) });
      await this.audit(tx, actor, 'attendance.calendar.version.update-draft', 'work_calendar', calendarId, { revision: expectedRevision + 1 });
      return tx.workCalendarVersion.findFirstOrThrow({ where: { tenantId: actor.tenantId, calendarId, id: versionId }, include: { holidays: true } });
    }, { isolationLevel: 'Serializable' });
  }

  async publishCalendarVersion(actor: ActorContext, calendarId: string, versionId: string, expectedRevision: number) {
    this.requireTenantAdmin(actor);
    return this.prisma.$transaction(async (tx) => {
      const version = await tx.workCalendarVersion.findFirst({ where: { tenantId: actor.tenantId, calendarId, id: versionId, revision: expectedRevision, status: 'DRAFT' } });
      if (!version) throw new ConflictException('Calendar draft changed or is unavailable; refresh and retry');
      const preview = await this.calendarPublishPreview(tx, actor.tenantId, calendarId, version);
      if (preview.conflicts.length) throw new ConflictException('Published calendar versions cannot have overlapping effective dates');
      const lastDate = new Date(version.effectiveFrom.getTime() - 86_400_000);
      for (const prior of preview.willEndVersions) {
        const closed = await tx.workCalendarVersion.updateMany({ where: { tenantId: actor.tenantId, calendarId, id: prior.id, revision: prior.revision, status: 'PUBLISHED', effectiveTo: null }, data: { effectiveTo: lastDate, revision: { increment: 1 } } });
        if (!closed.count) throw new ConflictException('Published calendar changed concurrently; refresh and retry');
      }
      const updated = await tx.workCalendarVersion.updateMany({ where: { tenantId: actor.tenantId, calendarId, id: version.id, revision: expectedRevision, status: 'DRAFT' }, data: { status: 'PUBLISHED', publishedAt: new Date(), revision: { increment: 1 } } });
      if (!updated.count) throw new ConflictException('Calendar draft changed; refresh and retry');
      await this.audit(tx, actor, 'attendance.calendar.publish', 'work_calendar', calendarId, { version: version.version, revision: expectedRevision + 1, effectiveFrom: version.effectiveFrom.toISOString().slice(0, 10) });
      return tx.workCalendarVersion.findFirstOrThrow({ where: { tenantId: actor.tenantId, calendarId, id: version.id } });
    }, { isolationLevel: 'Serializable' });
  }

  private async calendarPublishPreview(tx: Tx, tenantId: string, calendarId: string, version: { id: string; version: number; revision: number; effectiveFrom: Date; effectiveTo: Date | null }) {
    const existing = await tx.workCalendarVersion.findMany({ where: { tenantId, calendarId, status: 'PUBLISHED', id: { not: version.id } }, select: { id: true, version: true, revision: true, effectiveFrom: true, effectiveTo: true } });
    const overlaps = existing.filter(row => this.overlaps(version.effectiveFrom, version.effectiveTo, row.effectiveFrom, row.effectiveTo));
    const willEndVersions = overlaps.filter(row => !row.effectiveTo && row.effectiveFrom < version.effectiveFrom);
    const conflicts = overlaps.filter(row => !willEndVersions.includes(row));
    return {
      id: version.id,
      revision: version.revision,
      effectiveFrom: version.effectiveFrom.toISOString().slice(0, 10),
      conflicts: conflicts.map(row => ({ id: row.id, version: row.version, effectiveFrom: row.effectiveFrom.toISOString().slice(0, 10), effectiveTo: row.effectiveTo?.toISOString().slice(0, 10) ?? null })),
      willEndVersions: willEndVersions.map(row => ({ id: row.id, version: row.version, revision: row.revision, effectiveFrom: row.effectiveFrom.toISOString().slice(0, 10), effectiveTo: null })),
      canPublish: conflicts.length === 0,
    };
  }

  async previewCalendarVersion(actor: ActorContext, calendarId: string, versionId: string, expectedRevision: number) {
    this.requireTenantAdmin(actor);
    return this.prisma.$transaction(async (tx) => {
      const version = await tx.workCalendarVersion.findFirst({ where: { tenantId: actor.tenantId, calendarId, id: versionId, revision: expectedRevision, status: 'DRAFT' } });
      if (!version) throw new ConflictException('Calendar draft changed or is unavailable; refresh and retry');
      return this.calendarPublishPreview(tx, actor.tenantId, calendarId, version);
    }, { isolationLevel: 'RepeatableRead' });
  }

  private policyScope(input: LeavePolicyInput) {
    if (input.scopeType === 'TENANT' && (input.orgUnitId || input.positionId)) throw new BadRequestException('Tenant policies cannot include an organization or position id');
    if (input.scopeType === 'ORG_UNIT' && (!input.orgUnitId || input.positionId)) throw new BadRequestException('Organization policies require only an orgUnitId');
    if (input.scopeType === 'POSITION' && (!input.positionId || input.orgUnitId)) throw new BadRequestException('Position policies require only a positionId');
    return { ...(input.scopeType === 'ORG_UNIT' ? { orgUnitId: input.orgUnitId } : {}), ...(input.scopeType === 'POSITION' ? { positionId: input.positionId } : {}) };
  }

  private async validatePolicyReferences(tx: Tx, actor: ActorContext, input: LeavePolicyInput) {
    const scope = this.policyScope(input);
    const effectiveFrom = date(input.effectiveFrom, 'effectiveFrom');
    const effectiveTo = input.effectiveTo ? date(input.effectiveTo, 'effectiveTo') : null;
    if (effectiveTo && effectiveTo < effectiveFrom) throw new BadRequestException('effectiveTo must be on or after effectiveFrom');
    if (!Number.isInteger(input.minimumNoticeMinutes) || input.minimumNoticeMinutes < 0) throw new BadRequestException('minimumNoticeMinutes must be a nonnegative integer');
    if (input.maximumConsecutiveUnits !== undefined && (!Number.isFinite(input.maximumConsecutiveUnits) || input.maximumConsecutiveUnits <= 0)) throw new BadRequestException('maximumConsecutiveUnits must be greater than zero');
    const type = await tx.leaveType.findFirst({ where: { tenantId: actor.tenantId, id: input.leaveTypeId, active: true }, select: { id: true } });
    if (!type) throw new BadRequestException('An active tenant leave type is required');
    const calendar = await tx.workCalendarVersion.findFirst({ where: { tenantId: actor.tenantId, id: input.calendarVersionId, status: 'PUBLISHED' }, select: { id: true, effectiveFrom: true, effectiveTo: true } });
    if (!calendar) throw new BadRequestException('A published work calendar version in this tenant is required');
    if (effectiveFrom < calendar.effectiveFrom || (calendar.effectiveTo && (!effectiveTo || effectiveTo > calendar.effectiveTo))) throw new BadRequestException('Leave policy effective dates must be covered by the selected calendar version');
    if (input.scopeType === 'ORG_UNIT' && !await tx.orgUnit.findFirst({ where: { tenantId: actor.tenantId, id: input.orgUnitId, active: true }, select: { id: true } })) throw new BadRequestException('An active organization unit in this tenant is required');
    if (input.scopeType === 'POSITION' && !await tx.position.findFirst({ where: { tenantId: actor.tenantId, id: input.positionId, active: true }, select: { id: true } })) throw new BadRequestException('An active position in this tenant is required');
    return { scope, effectiveFrom, effectiveTo };
  }

  private overlaps(start: Date, end: Date | null, otherStart: Date, otherEnd: Date | null) {
    return start <= (otherEnd ?? new Date('9999-12-31T00:00:00.000Z')) && otherStart <= (end ?? new Date('9999-12-31T00:00:00.000Z'));
  }

  async createLeavePolicyDraft(actor: ActorContext, input: LeavePolicyInput) {
    this.requireTenantAdmin(actor);
    return this.prisma.$transaction(async (tx) => {
      const { scope, effectiveFrom, effectiveTo } = await this.validatePolicyReferences(tx, actor, input);
      const versions = await tx.leavePolicyVersion.findMany({ where: { tenantId: actor.tenantId, leaveTypeId: input.leaveTypeId, scopeType: input.scopeType, ...scope }, select: { version: true } });
      const version = Math.max(0, ...versions.map(row => row.version)) + 1;
      const row = await tx.leavePolicyVersion.create({ data: {
        tenantId: actor.tenantId, leaveTypeId: input.leaveTypeId, calendarVersionId: input.calendarVersionId, version,
        status: 'DRAFT', scopeType: input.scopeType, orgUnitId: scope.orgUnitId ?? null, positionId: scope.positionId ?? null, effectiveFrom, effectiveTo, unit: input.unit,
        minimumNoticeMinutes: input.minimumNoticeMinutes, maximumConsecutiveUnits: input.maximumConsecutiveUnits ?? null,
        allowOverlap: input.allowOverlap, requireSufficientBalance: input.requireSufficientBalance, createdByUserId: actor.userId,
      } });
      await this.audit(tx, actor, 'attendance.leave-policy.create', 'leave_policy_version', row.id, { version: row.version, scopeType: row.scopeType, effectiveFrom });
      return row;
    }, { isolationLevel: 'Serializable' });
  }

  async listLeavePolicies(actor: ActorContext) {
    this.requireTenantAdmin(actor);
    return this.prisma.leavePolicyVersion.findMany({ where: { tenantId: actor.tenantId }, include: { leaveType: { select: { code: true, name: true } }, calendarVersion: { select: { version: true, status: true, timeZone: true } }, orgUnit: { select: { id: true, code: true, name: true } }, position: { select: { id: true, code: true, title: true } } }, orderBy: [{ leaveTypeId: 'asc' }, { scopeType: 'asc' }, { effectiveFrom: 'desc' }, { version: 'desc' }] });
  }

  async updateLeavePolicyDraft(actor: ActorContext, id: string, expectedRevision: number, input: LeavePolicyDraftPatch) {
    this.requireTenantAdmin(actor);
    return this.prisma.$transaction(async (tx) => {
      const current = await tx.leavePolicyVersion.findFirst({ where: { tenantId: actor.tenantId, id, revision: expectedRevision, status: 'DRAFT' } });
      if (!current) throw new ConflictException('Leave policy draft changed or is unavailable; refresh and retry');
      const nextScopeType = input.scopeType ?? current.scopeType;
      const scopeChanged = input.scopeType !== undefined && input.scopeType !== current.scopeType;
      const merged: LeavePolicyInput = {
        leaveTypeId: input.leaveTypeId ?? current.leaveTypeId,
        calendarVersionId: input.calendarVersionId ?? current.calendarVersionId,
        scopeType: nextScopeType,
        orgUnitId: nextScopeType === 'ORG_UNIT' ? input.orgUnitId ?? (scopeChanged ? undefined : current.orgUnitId ?? undefined) : undefined,
        positionId: nextScopeType === 'POSITION' ? input.positionId ?? (scopeChanged ? undefined : current.positionId ?? undefined) : undefined,
        effectiveFrom: input.effectiveFrom ?? current.effectiveFrom.toISOString().slice(0, 10),
        effectiveTo: input.effectiveTo === undefined ? current.effectiveTo?.toISOString().slice(0, 10) : input.effectiveTo ?? undefined,
        unit: input.unit ?? current.unit,
        minimumNoticeMinutes: input.minimumNoticeMinutes ?? current.minimumNoticeMinutes,
        maximumConsecutiveUnits: input.maximumConsecutiveUnits === undefined ? (current.maximumConsecutiveUnits === null ? undefined : Number(current.maximumConsecutiveUnits)) : input.maximumConsecutiveUnits ?? undefined,
        allowOverlap: input.allowOverlap ?? current.allowOverlap,
        requireSufficientBalance: input.requireSufficientBalance ?? current.requireSufficientBalance,
      };
      const { scope, effectiveFrom, effectiveTo } = await this.validatePolicyReferences(tx, actor, merged);
      const claimed = await tx.leavePolicyVersion.updateMany({ where: { tenantId: actor.tenantId, id, revision: expectedRevision, status: 'DRAFT' }, data: {
        leaveTypeId: merged.leaveTypeId, calendarVersionId: merged.calendarVersionId, scopeType: merged.scopeType,
        orgUnitId: scope.orgUnitId ?? null, positionId: scope.positionId ?? null, effectiveFrom, effectiveTo, unit: merged.unit,
        minimumNoticeMinutes: merged.minimumNoticeMinutes, maximumConsecutiveUnits: merged.maximumConsecutiveUnits ?? null,
        allowOverlap: merged.allowOverlap, requireSufficientBalance: merged.requireSufficientBalance, revision: { increment: 1 },
      } });
      if (!claimed.count) throw new ConflictException('Leave policy draft changed; refresh and retry');
      await this.audit(tx, actor, 'attendance.leave-policy.update-draft', 'leave_policy_version', id, { revision: expectedRevision + 1 });
      return tx.leavePolicyVersion.findFirstOrThrow({ where: { tenantId: actor.tenantId, id } });
    }, { isolationLevel: 'Serializable' });
  }

  async previewLeavePolicy(actor: ActorContext, id: string, expectedRevision: number) {
    this.requireTenantAdmin(actor);
    return this.prisma.$transaction(async (tx) => {
      const draft = await tx.leavePolicyVersion.findFirst({ where: { tenantId: actor.tenantId, id, revision: expectedRevision, status: 'DRAFT' } });
      if (!draft) throw new ConflictException('Leave policy draft changed or is unavailable; refresh and retry');
      const { conflicts, willEndPolicies } = await this.policyOverlapPreview(tx, actor.tenantId, draft);
      return { id: draft.id, revision: draft.revision, scopeType: draft.scopeType, unit: draft.unit, effectiveFrom: draft.effectiveFrom.toISOString().slice(0, 10), effectiveTo: draft.effectiveTo?.toISOString().slice(0, 10) ?? null, conflicts, willEndPolicies, canPublish: conflicts.length === 0 };
    }, { isolationLevel: 'RepeatableRead' });
  }

  async publishLeavePolicy(actor: ActorContext, id: string, expectedRevision: number) {
    this.requireTenantAdmin(actor);
    return this.prisma.$transaction(async (tx) => {
      const draft = await tx.leavePolicyVersion.findFirst({ where: { tenantId: actor.tenantId, id, revision: expectedRevision, status: 'DRAFT' } });
      if (!draft) throw new ConflictException('Leave policy draft changed or is unavailable; refresh and retry');
      const preview = await this.policyOverlapPreview(tx, actor.tenantId, draft);
      if (preview.conflicts.length) throw new ConflictException('Another published leave policy overlaps at this scope and effective date');
      const calendar = await tx.workCalendarVersion.findFirst({ where: { tenantId: actor.tenantId, id: draft.calendarVersionId, status: 'PUBLISHED' }, select: { id: true } });
      if (!calendar) throw new ConflictException('The selected work calendar is no longer published');
      const previousDate = new Date(draft.effectiveFrom.getTime() - 86_400_000);
      for (const prior of preview.willEndPolicies) {
        const closed = await tx.leavePolicyVersion.updateMany({ where: { tenantId: actor.tenantId, id: prior.id, revision: prior.revision, status: 'PUBLISHED', effectiveTo: null }, data: { effectiveTo: previousDate, revision: { increment: 1 } } });
        if (!closed.count) throw new ConflictException('Published leave policy changed concurrently; refresh and retry');
      }
      const claimed = await tx.leavePolicyVersion.updateMany({ where: { tenantId: actor.tenantId, id, revision: expectedRevision, status: 'DRAFT' }, data: { status: 'PUBLISHED', publishedAt: new Date(), revision: { increment: 1 } } });
      if (!claimed.count) throw new ConflictException('Leave policy draft changed; refresh and retry');
      await this.audit(tx, actor, 'attendance.leave-policy.publish', 'leave_policy_version', id, { version: draft.version, revision: expectedRevision + 1 });
      return tx.leavePolicyVersion.findFirstOrThrow({ where: { tenantId: actor.tenantId, id } });
    }, { isolationLevel: 'Serializable' });
  }

  private async policyOverlapPreview(tx: Tx, tenantId: string, draft: { id: string; leaveTypeId: string; scopeType: 'TENANT' | 'ORG_UNIT' | 'POSITION'; orgUnitId: string | null; positionId: string | null; effectiveFrom: Date; effectiveTo: Date | null }) {
    const existing = await tx.leavePolicyVersion.findMany({ where: {
      tenantId, leaveTypeId: draft.leaveTypeId, scopeType: draft.scopeType, status: 'PUBLISHED', id: { not: draft.id },
      ...(draft.scopeType === 'ORG_UNIT' ? { orgUnitId: draft.orgUnitId } : {}), ...(draft.scopeType === 'POSITION' ? { positionId: draft.positionId } : {}),
    }, select: { id: true, version: true, revision: true, effectiveFrom: true, effectiveTo: true } });
    const overlaps = existing.filter(row => this.overlaps(draft.effectiveFrom, draft.effectiveTo, row.effectiveFrom, row.effectiveTo));
    const willEndPolicies = overlaps.filter(row => !row.effectiveTo && row.effectiveFrom < draft.effectiveFrom);
    const conflicts = overlaps.filter(row => !willEndPolicies.includes(row));
    return { conflicts, willEndPolicies };
  }
}
