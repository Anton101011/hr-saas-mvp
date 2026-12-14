import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException, ServiceUnavailableException, UnauthorizedException } from '@nestjs/common';
import { randomBytes, randomUUID, createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { basename, extname } from 'node:path';
import { BusinessType, DataScope, EmployeeStatus, Prisma, TrainingCourseStatus } from '@northstar/database';
import { ActorContext } from '../auth/auth.types';
import { EmployeeScopeService } from '../platform/employee-scope.service';
import { LearningService } from './learning.service';
import { rolesForPermission } from '../platform/authorization-policy';
import { effectiveAt } from '../platform/effective-period';
import { PrismaService } from '../prisma.service';
import { writeLocalizedNotifications } from '../notifications/notification-writer';
import { LearningStorageService } from './learning-storage.service';
import { learningActivityIri, recordXapiStatement } from './xapi-statements';
import { createLearningReminderPlans, normalizeLearningReminderOffsets } from './learning-reminders';
import { parseScorm12Package } from './scorm12-package';
import { AssignmentRuleInput, AssessmentAttemptInput, AssessmentInput, AssessmentReviewInput, CoursewareCategoryInput, CoursewareInput, LearningAnalyticsQuery, LearningAudienceSegmentInput, LearningCampaignInput, LearningCompetencyEvidenceReviewInput, LearningCourseInput, LearningCourseReviewInput, LearningNominationInput, LearningPathInput, LearningSessionInput, LearningSessionUpdateInput, QuestionBankItemInput, ScormRuntimeInput, SurveyInput, SurveyResponseInput, TrainerNoteInput } from './learning-module.dto';
import { WorkflowService } from '../workflows/workflow.service';

type UploadFile = { buffer: Buffer; originalname: string; mimetype: string; size: number };
const safeName = (value: string) => basename(value).replace(/[^\p{L}\p{N}._-]/gu, '_').slice(-180) || 'upload.bin';
const hash = (value: string) => createHash('sha256').update(value).digest('hex');
const jsonObject = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value);
function scormByteRange(size: number, header: string | undefined) {
  const full = { status: 200, start: 0, end: Math.max(0, size - 1), contentRange: null as string | null };
  if (!header) return full;
  const match = header.trim().match(/^bytes=(\d*)-(\d*)$/);
  if (!match || (!match[1] && !match[2])) return full;
  if (!size) return { status: 416, start: 0, end: -1, contentRange: `bytes */${size}` };
  let start: number, end: number;
  if (!match[1]) {
    const suffixLength = BigInt(match[2]);
    if (suffixLength <= 0n) return { status: 416, start: 0, end: -1, contentRange: `bytes */${size}` };
    start = suffixLength >= BigInt(size) ? 0 : size - Number(suffixLength); end = size - 1;
  } else {
    const requestedStart = BigInt(match[1]), requestedEnd = match[2] ? BigInt(match[2]) : BigInt(size - 1);
    if (requestedStart >= BigInt(size) || requestedEnd < requestedStart) return { status: 416, start: 0, end: -1, contentRange: `bytes */${size}` };
    start = Number(requestedStart); end = requestedEnd >= BigInt(size) ? size - 1 : Number(requestedEnd);
  }
  return { status: 206, start, end, contentRange: `bytes ${start}-${end}/${size}` };
}
type ScormPackageIndexEntry = { path: string; mimeType: string; sizeBytes: number; storageKey: string };
const scormPackageIndex = (value: unknown): ScormPackageIndexEntry[] | null => Array.isArray(value) && value.every(item => jsonObject(item) && typeof item.path === 'string' && typeof item.mimeType === 'string' && Number.isSafeInteger(item.sizeBytes) && typeof item.storageKey === 'string') ? value as ScormPackageIndexEntry[] : null;
const scormWritableFields: Record<string, { maxLength: number; values?: string[]; pattern?: RegExp; number?: boolean }> = {
  'cmi.core.lesson_status': { maxLength: 20, values: ['passed', 'completed', 'failed', 'incomplete', 'browsed', 'not attempted'] },
  'cmi.core.lesson_location': { maxLength: 255 },
  'cmi.suspend_data': { maxLength: 4096 },
  'cmi.core.score.raw': { maxLength: 32, number: true },
  'cmi.core.score.min': { maxLength: 32, number: true },
  'cmi.core.score.max': { maxLength: 32, number: true },
  'cmi.core.session_time': { maxLength: 16, pattern: /^\d{2,4}:[0-5]\d:[0-5]\d(?:\.\d{1,2})?$/ },
  'cmi.core.exit': { maxLength: 16, values: ['', 'time-out', 'suspend', 'logout', 'normal'] },
  'cmi.student_preference.audio': { maxLength: 8, number: true },
  'cmi.student_preference.language': { maxLength: 255 },
  'cmi.student_preference.speed': { maxLength: 8, number: true },
  'cmi.student_preference.text': { maxLength: 8, number: true },
};
function scormDynamicField(key: string) {
  const match = key.match(/^cmi\.(objectives|interactions)\.(\d{1,2})\.(.+)$/);
  if (!match || Number(match[2]) >= 100) return null;
  const [, collection, , field] = match;
  if (collection === 'objectives') {
    if (field === 'id') return { maxLength: 255 };
    if (field === 'status') return { maxLength: 20, values: ['passed', 'completed', 'failed', 'incomplete', 'browsed', 'not attempted'] };
    if (/^score\.(raw|min|max)$/.test(field)) return { maxLength: 32, number: true };
    return null;
  }
  if (field === 'id') return { maxLength: 255 };
  if (field === 'time') return { maxLength: 8, pattern: /^\d{2}:\d{2}:\d{2}(?:\.\d{1,2})?$/ };
  if (field === 'type') return { maxLength: 20, values: ['true-false', 'choice', 'fill-in', 'matching', 'performance', 'sequencing', 'likert', 'numeric', 'other'] };
  if (field === 'weighting') return { maxLength: 32, number: true };
  if (field === 'student_response') return { maxLength: 255 };
  if (field === 'result') return { maxLength: 20, values: ['correct', 'wrong', 'unanticipated', 'neutral'] };
  if (field === 'latency') return { maxLength: 16, pattern: /^\d{2,4}:\d{2}:\d{2}(?:\.\d{1,2})?$/ };
  const nested = field.match(/^(objectives|correct_responses)\.(\d{1,2})\.(id|pattern)$/);
  if (nested && Number(nested[2]) < 100 && (nested[1] === 'objectives' ? nested[3] === 'id' : nested[3] === 'pattern')) return { maxLength: 255 };
  return null;
}
function normalizeScormCMI(value: unknown) {
  if (!jsonObject(value) || Object.keys(value).length > 2_500) throw new BadRequestException('SCORM runtime data is malformed');
  const result: Record<string, string> = {};
  const arrayIndices = new Map<string, Set<number>>();
  for (const [key, raw] of Object.entries(value)) {
    const field = scormWritableFields[key] ?? scormDynamicField(key);
    if (!field || typeof raw !== 'string' || raw.length > field.maxLength) throw new BadRequestException('SCORM runtime data contains an unsupported CMI field');
    if (field.values && !field.values.includes(raw)) throw new BadRequestException('SCORM runtime data contains an invalid status value');
    if (field.pattern && raw !== '' && !field.pattern.test(raw)) throw new BadRequestException('SCORM runtime data contains an invalid time value');
    if (field.number && raw !== '' && (!Number.isFinite(Number(raw)) || Math.abs(Number(raw)) > 1_000_000)) throw new BadRequestException('SCORM runtime score is invalid');
    const indexed = key.match(/^cmi\.(objectives|interactions)\.(\d{1,2})\.(.+)$/);
    if (indexed) {
      const parentIndex = Number(indexed[2]), parentIndices = arrayIndices.get(indexed[1]) ?? new Set<number>();
      parentIndices.add(parentIndex); arrayIndices.set(indexed[1], parentIndices);
      const nested = indexed[1] === 'interactions' ? indexed[3].match(/^(objectives|correct_responses)\.(\d{1,2})\./) : null;
      if (nested) {
        const collection = `interactions.${parentIndex}.${nested[1]}`, indices = arrayIndices.get(collection) ?? new Set<number>();
        indices.add(Number(nested[2])); arrayIndices.set(collection, indices);
      }
    }
    result[key] = raw;
  }
  for (const indices of arrayIndices.values()) if (indices.size > 100 || Array.from({ length: indices.size }, (_, index) => index).some(index => !indices.has(index))) throw new BadRequestException('SCORM runtime array indices must be contiguous and stay below 100');
  const rawScore = result['cmi.core.score.raw'], minimum = result['cmi.core.score.min'], maximum = result['cmi.core.score.max'];
  if (minimum && maximum && Number(minimum) > Number(maximum) || rawScore && minimum && Number(rawScore) < Number(minimum) || rawScore && maximum && Number(rawScore) > Number(maximum)) throw new BadRequestException('SCORM runtime score range is invalid');
  return result;
}
function scormXapiResult(cmi: Prisma.JsonObject, status: string) {
  const raw = Number(cmi['cmi.core.score.raw']), min = Number(cmi['cmi.core.score.min'] ?? '0'), max = Number(cmi['cmi.core.score.max'] ?? '100');
  const hasRange = typeof cmi['cmi.core.score.min'] === 'string' && typeof cmi['cmi.core.score.max'] === 'string';
  const score = typeof cmi['cmi.core.score.raw'] === 'string' && cmi['cmi.core.score.raw'] !== '' && Number.isFinite(raw) ? { raw, ...(hasRange && Number.isFinite(min) && Number.isFinite(max) && max > min ? { min, max, scaled: (raw - min) / (max - min) } : {}) } : undefined;
  const time = typeof cmi['cmi.core.session_time'] === 'string' ? cmi['cmi.core.session_time'].match(/^(\d{2,4}):([0-5]\d):([0-5]\d)(?:\.(\d{1,2}))?$/) : null;
  const duration = time ? `PT${Number(time[1])}H${Number(time[2])}M${Number(time[3])}${time[4] ? `.${time[4].padEnd(2, '0')}` : ''}S` : undefined;
  return { ...(score ? { score } : {}), ...(duration ? { duration } : {}), ...(status === 'passed' ? { success: true } : status === 'failed' ? { success: false } : {}) };
}
function scormTimeCentiseconds(value: unknown) {
  if (typeof value !== 'string') return 0;
  const match = value.match(/^(\d{2,4}):([0-5]\d):([0-5]\d)(?:\.(\d{1,2}))?$/);
  if (!match) return 0;
  return ((Number(match[1]) * 60 + Number(match[2])) * 60 + Number(match[3])) * 100 + Number((match[4] ?? '').padEnd(2, '0'));
}
function formatScormTime(totalCentiseconds: number) {
  const max = 9999 * 360_000 + 359_999;
  const safe = Math.max(0, Math.min(totalCentiseconds, max));
  const hours = Math.floor(safe / 360_000), minutes = Math.floor(safe % 360_000 / 6_000), seconds = Math.floor(safe % 6_000 / 100), centiseconds = safe % 100;
  return `${String(hours).padStart(4, '0')}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}.${String(centiseconds).padStart(2, '0')}`;
}
function readScormBearer(header: string | undefined) {
  const match = header?.match(/^Bearer ([A-Za-z0-9_-]{43})$/);
  if (!match) throw new UnauthorizedException('SCORM launch token is invalid or expired');
  return match[1];
}
function localDate(now: Date, timeZone: string) {
  try {
    const parts = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(now);
    const values = Object.fromEntries(parts.map(part => [part.type, part.value]));
    return `${values.year}-${values.month}-${values.day}`;
  } catch {
    return now.toISOString().slice(0, 10);
  }
}
function addCalendarDays(dateOnly: string, days: number) {
  const date = new Date(`${dateOnly}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}
function startOfDayInTimeZone(dateOnly: string, timeZone: string) {
  const [year, month, day] = dateOnly.split('-').map(Number);
  const targetAsUtc = Date.UTC(year, month - 1, day);
  let estimate = targetAsUtc;
  for (let attempt = 0; attempt < 4; attempt++) {
    const parts = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(estimate));
    const values = Object.fromEntries(parts.map(part => [part.type, part.value]));
    const localAsUtc = Date.UTC(Number(values.year), Number(values.month) - 1, Number(values.day), Number(values.hour), Number(values.minute), Number(values.second));
    const corrected = targetAsUtc - (localAsUtc - estimate);
    if (corrected === estimate) break;
    estimate = corrected;
  }
  return new Date(estimate);
}
function nextDateOnly(dateOnly: string) {
  const next = new Date(`${dateOnly}T00:00:00.000Z`);
  next.setUTCDate(next.getUTCDate() + 1);
  return next.toISOString().slice(0, 10);
}
function dateRangeInTimeZone(from: string | undefined, to: string | undefined, timeZone: string) {
  return from || to ? { ...(from ? { gte: startOfDayInTimeZone(from, timeZone) } : {}), ...(to ? { lt: startOfDayInTimeZone(nextDateOnly(to), timeZone) } : {}) } : undefined;
}
function csvCell(value: unknown) {
  let text = value == null ? '' : typeof value === 'string' ? value : String(value);
  if (/^\s*[=+\-@]/.test(text)) text = `'${text}`;
  return `"${text.replace(/"/g, '""')}"`;
}
function validateUpload(file: UploadFile) {
  const extension = extname(file.originalname).toLowerCase(), mime = file.mimetype.toLowerCase(), head = file.buffer.subarray(0, 12);
  const expected: Record<string, string[]> = {
    '.pdf': ['application/pdf'], '.png': ['image/png'], '.jpg': ['image/jpeg'], '.jpeg': ['image/jpeg'], '.webp': ['image/webp'],
    '.doc': ['application/msword'], '.docx': ['application/vnd.openxmlformats-officedocument.wordprocessingml.document'],
    '.ppt': ['application/vnd.ms-powerpoint'], '.pptx': ['application/vnd.openxmlformats-officedocument.presentationml.presentation'],
    '.xls': ['application/vnd.ms-excel'], '.xlsx': ['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'],
    '.mp3': ['audio/mpeg'], '.m4a': ['audio/mp4', 'audio/x-m4a'], '.wav': ['audio/wav', 'audio/x-wav'],
  };
  if (!expected[extension]?.includes(mime)) throw new BadRequestException('Declared MIME type does not match the file extension');
  const valid = extension === '.pdf' ? head.subarray(0, 5).toString() === '%PDF-'
    : extension === '.png' ? head.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
      : ['.jpg', '.jpeg'].includes(extension) ? head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff
        : extension === '.webp' ? head.subarray(0, 4).toString() === 'RIFF' && head.subarray(8, 12).toString() === 'WEBP'
          : ['.docx', '.pptx', '.xlsx'].includes(extension) ? head.subarray(0, 2).toString() === 'PK'
            : ['.doc', '.ppt', '.xls'].includes(extension) ? head.subarray(0, 4).equals(Buffer.from([0xd0, 0xcf, 0x11, 0xe0]))
              : extension === '.mp3' ? head.subarray(0, 3).toString() === 'ID3' || (head[0] === 0xff && (head[1] & 0xe0) === 0xe0)
                : extension === '.m4a' ? head.subarray(4, 8).toString() === 'ftyp'
                  : extension === '.wav' ? head.subarray(0, 4).toString() === 'RIFF' && head.subarray(8, 12).toString() === 'WAVE'
                    : false;
  if (!valid) throw new BadRequestException('File contents do not match the declared type');
}
function secureExternalUrl(value: string) {
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' || url.username || url.password) throw new Error('unsafe');
    return url.toString();
  } catch {
    throw new BadRequestException('External courseware links must use a valid HTTPS URL');
  }
}
const isUuid = (value: unknown): value is string => typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
const validDateOnly = (value: string) => /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(`${value}T00:00:00Z`)) && new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value;

type AssignmentSegment = { dimension: 'orgUnit' | 'position'; name: string; employees: number; assigned: number; started: number; completed: number; overdueEmployees: number; overdueAssignments: number; dueSoonEmployees: number; dueSoonAssignments: number };
type SegmentComparison = { name: string; employeeCount: number; assigned: number; started: number; completed: number; startRatePercent: number | null; completionRatePercent: number | null };
type AssignmentTrend = { month: string; total: number; assigned: number; started: number; completed: number };

@Injectable()
export class LearningModuleService {
  constructor(private readonly prisma: PrismaService, private readonly scopes: EmployeeScopeService, private readonly storage: LearningStorageService, private readonly learning: LearningService, private readonly workflows: WorkflowService) {}

  private require(actor: ActorContext, permission: string) {
    if (!actor.permissionCodes.includes(permission)) throw new ForbiddenException(`${permission} is required`);
  }
  private hasTenantScope(actor: ActorContext, permission: string) {
    return rolesForPermission(actor.roles, permission).some(role => role.dataScope === DataScope.TENANT);
  }
  private requireTenant(actor: ActorContext, permission: string) {
    this.require(actor, permission);
    if (!this.hasTenantScope(actor, permission)) throw new ForbiddenException(`Tenant-wide ${permission} is required`);
  }
  private async audit(actor: ActorContext, action: string, type: string, id: string, summary: object) {
    await this.prisma.auditLog.create({ data: { tenantId: actor.tenantId, actorUserId: actor.userId, action, resourceType: type, resourceId: id, summary: JSON.stringify(summary) } });
  }
  private certificatePolicy(input: LearningCourseInput) {
    if (!input.certificateEnabled) return { certificateEnabled: false, certificateValidityDays: null, renewalLeadDays: null };
    const validityDays = input.certificateValidityDays ?? null;
    const renewalLeadDays = input.renewalLeadDays ?? (validityDays && validityDays > 1 ? Math.min(30, validityDays - 1) : null);
    if (renewalLeadDays !== null && (!validityDays || renewalLeadDays >= validityDays)) throw new BadRequestException('A renewal window requires a finite validity and must be shorter than the certificate validity period');
    return { certificateEnabled: true, certificateValidityDays: validityDays, renewalLeadDays };
  }
  private async validateCompetencyOutcomes(tenantId: string, outcomes: LearningCourseInput['competencyOutcomes']) {
    const rows = outcomes ?? [];
    if (rows.length > 100 || rows.some(item => !jsonObject(item) || !isUuid(item.competencyId) || !Number.isInteger(item.targetLevel) || Number(item.targetLevel) < 1 || typeof item.required !== 'undefined' && typeof item.required !== 'boolean') || new Set(rows.map(item => item.competencyId)).size !== rows.length) throw new BadRequestException('Course competency outcomes must use unique active competency IDs and integer target levels');
    if (!rows.length) return [];
    const competencies = await this.prisma.competency.findMany({ where: { tenantId, active: true, id: { in: rows.map(item => item.competencyId) } }, select: { id: true, maxLevel: true } });
    if (competencies.length !== rows.length || rows.some(item => item.targetLevel > (competencies.find(row => row.id === item.competencyId)?.maxLevel ?? 0))) throw new BadRequestException('Course competency target level is outside the active competency range');
    return rows.map(item => ({ competencyId: item.competencyId, targetLevel: item.targetLevel, required: item.required ?? true }));
  }
  async listCompetencies(actor: ActorContext) {
    this.requireTenant(actor, 'learning.course_manage');
    return this.prisma.competency.findMany({ where: { tenantId: actor.tenantId, active: true }, select: { id: true, code: true, name: true, maxLevel: true }, orderBy: [{ code: 'asc' }, { id: 'asc' }], take: 200 });
  }
  async myCompetencyRecommendations(actor: ActorContext) {
    this.require(actor, 'learning.read');
    const now = new Date();
    const employee = actor.employeeId ? await this.prisma.employee.findFirst({ where: { tenantId: actor.tenantId, id: actor.employeeId, userId: actor.userId, status: { in: ['ACTIVE', 'PENDING_EXIT'] } }, select: { id: true, positionId: true } }) : null;
    if (!employee) return { linked: false, profileMapped: false, gaps: [], items: [] };
    const binding = await this.prisma.positionProfileBinding.findFirst({
      where: { tenantId: actor.tenantId, positionId: employee.positionId, cancelledAt: null, ...effectiveAt(now) },
      include: {
        profileVersion: {
          include: {
            requirements: {
              include: { competency: { select: { id: true, code: true, name: true } } },
            },
          },
        },
      },
      orderBy: { validFrom: 'desc' },
    });
    if (!binding) return { linked: true, profileMapped: false, gaps: [], items: [] };
    const requirements = binding.profileVersion.requirements;
    const competencyIds = [...new Set(requirements.map(item => item.competencyId))];
    const assessments = competencyIds.length ? await this.prisma.competencyAssessment.findMany({ where: { tenantId: actor.tenantId, employeeId: employee.id, competencyId: { in: competencyIds }, OR: [{ validUntil: null }, { validUntil: { gt: now } }] }, orderBy: [{ assessedAt: 'desc' }, { id: 'desc' }], select: { competencyId: true, level: true } }) : [];
    const levels = new Map<string, number>();
    for (const assessment of assessments) if (!levels.has(assessment.competencyId)) levels.set(assessment.competencyId, assessment.level);
    const gaps = requirements.filter(item => (levels.get(item.competencyId) ?? 0) < item.targetLevel).map(item => ({ competencyId: item.competencyId, code: item.competency.code, name: item.competency.name, currentLevel: levels.get(item.competencyId) ?? 0, targetLevel: item.targetLevel, required: item.required }));
    if (!gaps.length) return { linked: true, profileMapped: true, gaps, items: [] };
    const gapIds = gaps.map(gap => gap.competencyId);
    const versions = await this.prisma.learningCourseVersion.findMany({ where: { tenantId: actor.tenantId, publishedAt: { not: null }, course: { status: 'PUBLISHED' }, competencyOutcomes: { some: { competencyId: { in: gapIds } } } }, include: { course: { select: { id: true, title: true, category: true } }, competencyOutcomes: { where: { competencyId: { in: gapIds } }, include: { competency: { select: { id: true, name: true } } } } }, orderBy: [{ title: 'asc' }, { version: 'desc' }], take: 200 });
    const assignments = await this.prisma.learningAssignment.findMany({ where: { tenantId: actor.tenantId, employeeId: employee.id, courseVersionId: { in: versions.map(version => version.id) }, status: { not: 'CANCELLED' } }, select: { courseVersionId: true, status: true } });
    const assigned = new Map(assignments.map(item => [item.courseVersionId, item.status]));
    const items = versions.map(version => ({ courseId: version.course.id, courseVersionId: version.id, title: version.title, category: version.course.category, version: version.version, status: assigned.get(version.id) ?? null, competencies: version.competencyOutcomes.map(outcome => ({ competencyId: outcome.competencyId, name: outcome.competency.name, targetLevel: outcome.targetLevel, currentLevel: levels.get(outcome.competencyId) ?? 0, required: outcome.required })) })).filter(item => item.competencies.some(outcome => outcome.currentLevel < outcome.targetLevel));
    return { linked: true, profileMapped: true, gaps, items };
  }

  async listCategories(actor: ActorContext) {
    this.require(actor, 'learning.read');
    return this.prisma.coursewareCategory.findMany({ where: { tenantId: actor.tenantId, active: true }, orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }] });
  }
  async createCategory(actor: ActorContext, input: CoursewareCategoryInput) {
    this.requireTenant(actor, 'learning.courseware_manage');
    const category = await this.prisma.coursewareCategory.create({ data: { tenantId: actor.tenantId, name: input.name.trim(), code: input.code.trim().toUpperCase() } });
    await this.audit(actor, 'learning.courseware.category.create', 'courseware_category', category.id, {});
    return category;
  }
  async listCourseware(actor: ActorContext, query: { categoryId?: string; search?: string } = {}) {
    this.require(actor, 'learning.read');
    const canManage = this.hasTenantScope(actor, 'learning.courseware_manage');
    const rows = await this.prisma.coursewareAsset.findMany({ where: { tenantId: actor.tenantId, active: true, ...(query.categoryId ? { categoryId: query.categoryId } : {}), ...(query.search ? { title: { contains: query.search.slice(0, 100), mode: 'insensitive' } } : {}), ...(!canManage ? { visibility: { in: ['ORGANIZATION', 'PUBLIC'] } } : {}) }, include: { category: { select: { id: true, name: true, code: true } } }, orderBy: { updatedAt: 'desc' }, take: 200 });
    return rows.map(row => ({ ...row, sizeBytes: row.sizeBytes?.toString() ?? null }));
  }
  async createCourseware(actor: ActorContext, input: CoursewareInput, file?: UploadFile) {
    this.requireTenant(actor, 'learning.courseware_manage');
    const externalUrl = input.externalUrl ? secureExternalUrl(input.externalUrl) : null;
    if (input.externalUrl && input.externalUrl.length > 2000) throw new BadRequestException('External courseware link is too long');
    if (input.mediaKind === 'video_link' && !externalUrl) throw new BadRequestException('Video courseware needs an HTTPS link');
    if (input.mediaKind !== 'video_link' && externalUrl) throw new BadRequestException('External links are supported for video courseware only');
    if (input.mediaKind === 'scorm12' && !file) throw new BadRequestException('Upload a SCORM 1.2 ZIP package');
    if (input.categoryId && !await this.prisma.coursewareCategory.findFirst({ where: { tenantId: actor.tenantId, id: input.categoryId, active: true }, select: { id: true } })) throw new NotFoundException('Courseware category not found');
    let fileName: string | null = null, mimeType: string | null = null, sizeBytes: bigint | null = null, storageKey: string | null = null;
    const scormPackage = file && input.mediaKind === 'scorm12' ? parseScorm12Package(file.buffer) : null;
    const assetId = randomUUID();
    let packageFiles: Array<{ path: string; mimeType: string; sizeBytes: number; storageKey: string }> | null = null;
    if (scormPackage) {
      fileName = safeName(file!.originalname); mimeType = 'application/zip'; sizeBytes = BigInt(file!.size);
      packageFiles = [];
      for (const packageFile of scormPackage.files) {
        const key = `${actor.tenantId}/${assetId}/v1/${packageFile.path}`;
        await this.storage.write(key, packageFile.buffer, packageFile.mimeType);
        packageFiles.push({ path: packageFile.path, mimeType: packageFile.mimeType, sizeBytes: packageFile.sizeBytes, storageKey: key });
      }
    } else if (file) {
      if (file.size > 25 * 1024 * 1024) throw new BadRequestException('Courseware file must be 25 MB or smaller');
      validateUpload(file);
      fileName = safeName(file.originalname); mimeType = file.mimetype.slice(0, 150); sizeBytes = BigInt(file.size);
      storageKey = `${actor.tenantId}/${randomBytes(18).toString('hex')}/${fileName}`;
      await this.storage.write(storageKey, file.buffer, mimeType);
    } else if (input.mediaKind !== 'video_link' && !input.externalUrl) {
      throw new BadRequestException('Upload a supported document, image, or audio file');
    }
    const asset = await this.prisma.$transaction(async tx => {
      const created = await tx.coursewareAsset.create({ data: { id: assetId, tenantId: actor.tenantId, createdByUserId: actor.userId, categoryId: input.categoryId ?? null, title: input.title.trim(), description: input.description?.trim() || null, fileName, mimeType, sizeBytes, storageKey, externalUrl, mediaKind: input.mediaKind, tags: (input.tags ?? []).map(tag => tag.trim()).filter(Boolean), visibility: input.visibility ?? 'ORGANIZATION' } });
      await tx.coursewareAssetVersion.create({ data: { tenantId: actor.tenantId, assetId: created.id, version: 1, fileName, mimeType, sizeBytes, storageKey, externalUrl, ...(scormPackage ? { packageStandard: 'SCORM_1_2', packageLaunchPath: scormPackage.launchPath, packageFiles: packageFiles as Prisma.InputJsonValue } : {}) } });
      return created;
    });
    await this.audit(actor, 'learning.courseware.create', 'courseware_asset', asset.id, { mediaKind: asset.mediaKind });
    return { ...asset, sizeBytes: asset.sizeBytes?.toString() ?? null };
  }
  async replaceCourseware(actor: ActorContext, id: string, input: CoursewareInput, file?: UploadFile) {
    this.requireTenant(actor, 'learning.courseware_manage');
    const existing = await this.prisma.coursewareAsset.findFirst({ where: { tenantId: actor.tenantId, id, active: true } });
    if (!existing) throw new NotFoundException('Courseware not found');
    if (input.categoryId && !await this.prisma.coursewareCategory.findFirst({ where: { tenantId: actor.tenantId, id: input.categoryId, active: true }, select: { id: true } })) throw new NotFoundException('Courseware category not found');
    const nextExternalUrl = input.externalUrl ? secureExternalUrl(input.externalUrl) : file ? null : existing.externalUrl;
    if (input.mediaKind === 'video_link' && !nextExternalUrl) throw new BadRequestException('Video courseware needs an HTTPS link');
    if (input.mediaKind === 'scorm12' && !file) throw new BadRequestException('Upload a SCORM 1.2 ZIP package');
    if (input.mediaKind !== 'video_link' && nextExternalUrl) throw new BadRequestException('External links are supported for video courseware only');
    let fileName = existing.fileName, mimeType = existing.mimeType, sizeBytes = existing.sizeBytes, storageKey = existing.storageKey;
    const version = existing.currentVersion + 1;
    const scormPackage = file && input.mediaKind === 'scorm12' ? parseScorm12Package(file.buffer) : null;
    let packageFiles: Array<{ path: string; mimeType: string; sizeBytes: number; storageKey: string }> | null = null;
    if (scormPackage) {
      fileName = safeName(file!.originalname); mimeType = 'application/zip'; sizeBytes = BigInt(file!.size); storageKey = null;
      packageFiles = [];
      for (const packageFile of scormPackage.files) {
        const key = `${actor.tenantId}/${id}/v${version}/${packageFile.path}`;
        await this.storage.write(key, packageFile.buffer, packageFile.mimeType);
        packageFiles.push({ path: packageFile.path, mimeType: packageFile.mimeType, sizeBytes: packageFile.sizeBytes, storageKey: key });
      }
    } else if (file) {
      if (file.size > 25 * 1024 * 1024) throw new BadRequestException('Courseware file must be 25 MB or smaller');
      validateUpload(file);
      fileName = safeName(file.originalname); mimeType = file.mimetype.slice(0, 150); sizeBytes = BigInt(file.size);
      storageKey = `${actor.tenantId}/${randomBytes(18).toString('hex')}/${fileName}`;
      await this.storage.write(storageKey, file.buffer, mimeType);
    }
    const nextStorageKey = scormPackage ? null : file ? storageKey : input.externalUrl ? null : existing.storageKey;
    const updated = await this.prisma.$transaction(async tx => {
      const row = await tx.coursewareAsset.update({ where: { tenantId_id: { tenantId: actor.tenantId, id } }, data: { categoryId: input.categoryId ?? null, title: input.title.trim(), description: input.description?.trim() || null, fileName, mimeType, sizeBytes, storageKey: nextStorageKey, externalUrl: nextExternalUrl, mediaKind: input.mediaKind, tags: input.tags ?? [], visibility: input.visibility ?? existing.visibility, currentVersion: version } });
      await tx.coursewareAssetVersion.create({ data: { tenantId: actor.tenantId, assetId: id, version, fileName, mimeType, sizeBytes, storageKey: nextStorageKey, externalUrl: nextExternalUrl, ...(scormPackage ? { packageStandard: 'SCORM_1_2', packageLaunchPath: scormPackage.launchPath, packageFiles: packageFiles as Prisma.InputJsonValue } : {}) } });
      return row;
    });
    await this.audit(actor, 'learning.courseware.replace', 'courseware_asset', id, { version });
    return { ...updated, sizeBytes: updated.sizeBytes?.toString() ?? null };
  }
  async readCourseware(actor: ActorContext, id: string, versionNumber?: number) {
    this.require(actor, 'learning.read');
    const row = await this.prisma.coursewareAsset.findFirst({ where: { tenantId: actor.tenantId, id, active: true } });
    if (!row || (row.visibility === 'PRIVATE' && !this.hasTenantScope(actor, 'learning.courseware_manage'))) throw new NotFoundException('Courseware not found');
    const version = versionNumber ? await this.prisma.coursewareAssetVersion.findFirst({ where: { tenantId: actor.tenantId, assetId: id, version: versionNumber } }) : null;
    if (versionNumber && !version) throw new NotFoundException('Courseware version not found');
    const externalUrl = version ? version.externalUrl : row.externalUrl;
    const storageKey = version ? version.storageKey : row.storageKey;
    if (externalUrl) return { kind: 'external' as const, fileName: version?.fileName ?? row.fileName ?? 'courseware', mimeType: version?.mimeType ?? row.mimeType ?? 'application/octet-stream', externalUrl };
    if (!storageKey) throw new NotFoundException('Courseware file is unavailable');
    const buffer = await this.storage.read(storageKey).catch(() => null);
    if (!buffer) throw new NotFoundException('Courseware file is unavailable');
    return { kind: 'file' as const, fileName: version?.fileName ?? row.fileName ?? 'courseware', mimeType: version?.mimeType ?? row.mimeType ?? 'application/octet-stream', buffer };
  }
  private scormPlayerOrigin() {
    const value = process.env.SCORM_PLAYER_ORIGIN?.trim();
    if (!value) throw new ServiceUnavailableException('SCORM player origin is not configured');
    try {
      const origin = new URL(value);
      if (!['https:', 'http:'].includes(origin.protocol) || origin.username || origin.password || origin.pathname !== '/' || origin.search || origin.hash || (origin.protocol !== 'https:' && !['localhost', '127.0.0.1'].includes(origin.hostname))) throw new Error('unsafe origin');
      const webOrigin = process.env.WEB_ORIGIN ? new URL(process.env.WEB_ORIGIN).origin : null;
      if (webOrigin === origin.origin) throw new Error('player origin must be isolated');
      return origin.origin;
    } catch {
      throw new ServiceUnavailableException('SCORM player origin must be a dedicated HTTPS origin');
    }
  }
  async launchScormActivity(actor: ActorContext, assignmentId: string, activityId: string) {
    this.require(actor, 'learning.read');
    if (!actor.employeeId || !activityId.trim() || activityId.length > 100) throw new ForbiddenException('An active linked employee is required');
    const employee = await this.prisma.employee.findFirst({ where: { tenantId: actor.tenantId, id: actor.employeeId, userId: actor.userId, status: { in: ['ACTIVE', 'PENDING_EXIT'] } }, select: { id: true } });
    if (!employee) throw new ForbiddenException('An active linked employee is required');
    const assignment = await this.prisma.learningAssignment.findFirst({ where: { tenantId: actor.tenantId, id: assignmentId, employeeId: employee.id }, include: { courseVersion: { select: { id: true, title: true, activities: true } } } });
    if (!assignment || !assignment.courseVersion) throw new NotFoundException('Learning assignment not found');
    if (!['ASSIGNED', 'IN_PROGRESS'].includes(assignment.status)) throw new ConflictException('This learning assignment is not active');
    const activities: Prisma.JsonObject[] = Array.isArray(assignment.courseVersion.activities) ? assignment.courseVersion.activities.filter((item): item is Prisma.JsonObject => !!item && typeof item === 'object' && !Array.isArray(item)) : [];
    const activity = activities.find(item => item.id === activityId);
    if (!activity || activity.assetMediaKind !== 'scorm12' || typeof activity.assetId !== 'string' || !Number.isInteger(activity.assetVersion)) throw new NotFoundException('SCORM activity not found in this course version');
    const packageVersion = await this.prisma.coursewareAssetVersion.findFirst({ where: { tenantId: actor.tenantId, assetId: activity.assetId, version: Number(activity.assetVersion), packageStandard: 'SCORM_1_2' }, select: { packageLaunchPath: true, packageFiles: true } });
    const index = packageVersion ? scormPackageIndex(packageVersion.packageFiles) : null;
    if (!packageVersion?.packageLaunchPath || !index?.some(file => file.path === packageVersion.packageLaunchPath)) throw new ConflictException('The SCORM package version is unavailable');
    const playerOrigin = this.scormPlayerOrigin();
    const prior = await this.prisma.learningScormLaunchGrant.findFirst({ where: { tenantId: actor.tenantId, assignmentId, employeeId: employee.id, activityId }, select: { cmiData: true }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }] });
    const initialCmi = { ...(jsonObject(prior?.cmiData) ? prior.cmiData : { 'cmi.core.lesson_status': 'not attempted', 'cmi.core.lesson_location': '', 'cmi.suspend_data': '' }), 'cmi.core.session_time': '' } as Prisma.InputJsonObject;
    const token = randomBytes(32).toString('base64url'), tokenHash = hash(token), expiresAt = new Date(Date.now() + 15 * 60_000), hardExpiresAt = new Date(Date.now() + 8 * 60 * 60_000);
    await this.prisma.$transaction(async tx => {
      await tx.learningScormLaunchGrant.updateMany({ where: { tenantId: actor.tenantId, assignmentId, employeeId: employee.id, activityId, revokedAt: null, finishedAt: null }, data: { revokedAt: new Date() } });
      await tx.learningScormLaunchGrant.create({ data: { tenantId: actor.tenantId, tokenHash, assignmentId, employeeId: employee.id, courseVersionId: assignment.courseVersion!.id, activityId, assetId: activity.assetId as string, assetVersion: Number(activity.assetVersion), assignmentVersion: assignment.version, cmiData: initialCmi, expiresAt, hardExpiresAt } });
      await recordXapiStatement(tx, { tenantId: actor.tenantId, employeeId: employee.id, verb: 'launched', verbDisplay: 'launched', objectId: learningActivityIri(assignment.courseVersion!.id, activityId), objectName: typeof activity.title === 'string' ? activity.title : assignment.title, objectType: 'learning-activity', occurredAt: new Date(), assignmentId, courseVersionId: assignment.courseVersion!.id });
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    return { launchUrl: `${playerOrigin}/launch#grant=${token}`, expiresAt: expiresAt.toISOString() };
  }
  private async scormGrant(token: string) {
    const tokenHash = hash(token);
    const grant = await this.prisma.learningScormLaunchGrant.findUnique({ where: { tokenHash } });
    if (!grant) throw new UnauthorizedException('SCORM launch token is invalid or expired');
    const expected = Buffer.from(grant.tokenHash, 'hex'), supplied = Buffer.from(tokenHash, 'hex');
    if (expected.length !== supplied.length || !timingSafeEqual(expected, supplied) || grant.expiresAt <= new Date() || grant.revokedAt || grant.finishedAt) throw new UnauthorizedException('SCORM launch token is invalid or expired');
    return grant;
  }
  async scormLaunchData(authorization: string | undefined) {
    const grant = await this.scormGrant(readScormBearer(authorization));
    const [employee, packageVersion] = await Promise.all([
      this.prisma.employee.findFirst({ where: { tenantId: grant.tenantId, id: grant.employeeId }, select: { employeeNo: true, fullName: true } }),
      this.prisma.coursewareAssetVersion.findFirst({ where: { tenantId: grant.tenantId, assetId: grant.assetId, version: grant.assetVersion, packageStandard: 'SCORM_1_2' }, select: { packageLaunchPath: true, packageFiles: true } }),
    ]);
    const index = packageVersion ? scormPackageIndex(packageVersion.packageFiles) : null;
    if (!employee || !packageVersion?.packageLaunchPath || !index?.some(file => file.path === packageVersion.packageLaunchPath)) throw new NotFoundException('SCORM launch package is unavailable');
    return { launchPath: packageVersion.packageLaunchPath, studentId: employee.employeeNo, studentName: employee.fullName, cmiData: grant.cmiData, commitVersion: grant.commitVersion };
  }
  async scormPackageFile(authorization: string | undefined, path: string, rangeHeader?: string) {
    const grant = await this.scormGrant(readScormBearer(authorization));
    const packageVersion = await this.prisma.coursewareAssetVersion.findFirst({ where: { tenantId: grant.tenantId, assetId: grant.assetId, version: grant.assetVersion, packageStandard: 'SCORM_1_2' }, select: { packageFiles: true } });
    const file = packageVersion && scormPackageIndex(packageVersion.packageFiles)?.find(entry => entry.path === path);
    if (!file) throw new NotFoundException('SCORM package file not found');
    const range = scormByteRange(file.sizeBytes, rangeHeader);
    if (range.status === 416) return { buffer: Buffer.alloc(0), mimeType: file.mimeType, status: range.status, contentRange: range.contentRange };
    const buffer = await (range.status === 206 ? this.storage.readRange(file.storageKey, range.start, range.end) : this.storage.read(file.storageKey)).catch(() => null);
    if (!buffer || buffer.length !== (range.status === 206 ? range.end - range.start + 1 : file.sizeBytes)) throw new NotFoundException('SCORM package file is unavailable');
    return { buffer, mimeType: file.mimeType, status: range.status, contentRange: range.contentRange };
  }
  async commitScormRuntime(authorization: string | undefined, input: ScormRuntimeInput) {
    const token = readScormBearer(authorization), grant = await this.scormGrant(token);
    const cmi = normalizeScormCMI(input.cmi), existing = jsonObject(grant.cmiData) ? grant.cmiData : {};
    const cmiData = { ...existing, ...cmi } as Prisma.InputJsonObject;
    const now = new Date();
    return this.prisma.$transaction(async tx => {
      const assignment = await tx.learningAssignment.findFirst({ where: { tenantId: grant.tenantId, id: grant.assignmentId, employeeId: grant.employeeId }, select: { version: true, status: true } });
      if (!assignment || assignment.version !== grant.assignmentVersion || !['ASSIGNED', 'IN_PROGRESS'].includes(assignment.status)) throw new ConflictException('Learning assignment changed; reopen the SCORM activity');
      const changedAssignment = await tx.learningAssignment.updateMany({ where: { tenantId: grant.tenantId, id: grant.assignmentId, employeeId: grant.employeeId, version: grant.assignmentVersion, status: assignment.status }, data: { status: 'IN_PROGRESS', version: { increment: 1 } } });
      if (!changedAssignment.count) throw new ConflictException('Learning assignment changed; reopen the SCORM activity');
      const expiresAt = new Date(Math.min(now.getTime() + 15 * 60_000, grant.hardExpiresAt.getTime()));
      const changedGrant = await tx.learningScormLaunchGrant.updateMany({ where: { id: grant.id, tokenHash: grant.tokenHash, commitVersion: grant.commitVersion, assignmentVersion: grant.assignmentVersion, expiresAt: { gt: now }, hardExpiresAt: { gt: now }, revokedAt: null, finishedAt: null }, data: { cmiData, commitVersion: { increment: 1 }, assignmentVersion: { increment: 1 }, expiresAt } });
      if (!changedGrant.count) throw new ConflictException('SCORM runtime state changed concurrently; retry the commit');
      return { cmiData, commitVersion: grant.commitVersion + 1, assignmentVersion: grant.assignmentVersion + 1, expiresAt: expiresAt.toISOString() };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }
  async finishScormRuntime(authorization: string | undefined, input: ScormRuntimeInput) {
    const token = readScormBearer(authorization), saved = await this.commitScormRuntime(authorization, input);
    const grant = await this.scormGrant(token), status = typeof saved.cmiData['cmi.core.lesson_status'] === 'string' ? saved.cmiData['cmi.core.lesson_status'] : '';
    const cmiData = { ...saved.cmiData, 'cmi.core.total_time': formatScormTime(scormTimeCentiseconds(grant.cmiData && jsonObject(grant.cmiData) ? grant.cmiData['cmi.core.total_time'] : undefined) + scormTimeCentiseconds(saved.cmiData['cmi.core.session_time'])) } as Prisma.InputJsonObject;
    const totalTimeSaved = await this.prisma.learningScormLaunchGrant.updateMany({ where: { id: grant.id, commitVersion: saved.commitVersion, assignmentVersion: saved.assignmentVersion, revokedAt: null, finishedAt: null }, data: { cmiData } });
    if (!totalTimeSaved.count) throw new ConflictException('SCORM runtime state changed concurrently; retry the finish');
    let assignment: unknown = null;
    if (status === 'completed' || status === 'passed') {
      const row = await this.prisma.learningAssignment.findFirst({ where: { tenantId: grant.tenantId, id: grant.assignmentId, employeeId: grant.employeeId }, include: { employee: { select: { userId: true, fullName: true } } } });
      if (!row || !row.employee.userId || row.version !== grant.assignmentVersion) throw new ConflictException('Learning assignment changed; reopen the SCORM activity');
      const progress = jsonObject(row.progress) ? row.progress : {};
      const previous = Array.isArray(progress.completedActivityIds) ? progress.completedActivityIds.filter((value): value is string => typeof value === 'string') : [];
      const actor: ActorContext = { userId: row.employee.userId, tenantId: grant.tenantId, displayName: row.employee.fullName, employeeId: grant.employeeId, orgUnitId: null, permissionCodes: ['learning.read'], roles: [] };
      assignment = await this.learning.updateProgress(actor, grant.assignmentId, { expectedVersion: grant.assignmentVersion, completedActivityIds: [...new Set([...previous, grant.activityId])], lastActivityId: grant.activityId }, grant.activityId, scormXapiResult(cmiData as Prisma.JsonObject, status));
    }
    const finishedAt = new Date();
    const marked = await this.prisma.learningScormLaunchGrant.updateMany({ where: { id: grant.id, commitVersion: saved.commitVersion, assignmentVersion: saved.assignmentVersion, revokedAt: null, finishedAt: null }, data: { finishedAt, revokedAt: finishedAt } });
    if (!marked.count) throw new ConflictException('SCORM launch grant was already closed');
    return { completed: status === 'completed' || status === 'passed', assignment };
  }
  async createCoursewareAccessLink(actor: ActorContext, id: string, versionNumber?: number) {
    this.require(actor, 'learning.read');
    const row = await this.prisma.coursewareAsset.findFirst({ where: { tenantId: actor.tenantId, id, active: true } });
    if (!row || (row.visibility === 'PRIVATE' && !this.hasTenantScope(actor, 'learning.courseware_manage'))) throw new NotFoundException('Courseware not found');
    const version = versionNumber ? await this.prisma.coursewareAssetVersion.findFirst({ where: { tenantId: actor.tenantId, assetId: id, version: versionNumber } }) : null;
    if (versionNumber && !version) throw new NotFoundException('Courseware version not found');
    const externalUrl = version ? version.externalUrl : row.externalUrl;
    if (externalUrl) return { externalUrl };
    const storageKey = version ? version.storageKey : row.storageKey;
    if (!storageKey) throw new NotFoundException('Courseware file is unavailable');
    const metadata = { fileName: version?.fileName ?? row.fileName ?? 'courseware', mimeType: version?.mimeType ?? row.mimeType ?? 'application/octet-stream' };
    const objectUrl = this.storage.signedReadUrl(storageKey, 300);
    if (objectUrl) return { contentUrl: objectUrl, ...metadata, expiresAt: new Date(Date.now() + 5 * 60_000).toISOString() };
    const secret = process.env.JWT_ACCESS_SECRET;
    if (!secret) throw new ForbiddenException('Content link signing is not configured');
    const expiresAt = Date.now() + 5 * 60_000;
    const payload = Buffer.from(JSON.stringify({ tenantId: actor.tenantId, assetId: id, version: versionNumber ?? null, expiresAt, nonce: randomBytes(12).toString('hex') })).toString('base64url');
    const signature = createHmac('sha256', secret).update(payload).digest('base64url');
    return { contentPath: `/api/v1/learning/content/${payload}.${signature}`, ...metadata, expiresAt: new Date(expiresAt).toISOString() };
  }
  async readSignedCourseware(token: string) {
    const secret = process.env.JWT_ACCESS_SECRET;
    if (!secret) throw new NotFoundException('Courseware access link not found');
    const [payload, supplied, extra] = token.split('.');
    if (!payload || !supplied || extra) throw new NotFoundException('Courseware access link not found');
    const expected = createHmac('sha256', secret).update(payload).digest();
    let actual: Buffer;
    try { actual = Buffer.from(supplied, 'base64url'); } catch { throw new NotFoundException('Courseware access link not found'); }
    if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) throw new NotFoundException('Courseware access link not found');
    let grant: { tenantId?: unknown; assetId?: unknown; version?: unknown; expiresAt?: unknown };
    try { grant = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')); } catch { throw new NotFoundException('Courseware access link not found'); }
    if (typeof grant.tenantId !== 'string' || typeof grant.assetId !== 'string' || typeof grant.expiresAt !== 'number' || grant.expiresAt <= Date.now() || grant.expiresAt > Date.now() + 5 * 60_000 + 5_000 || (grant.version !== null && typeof grant.version !== 'number')) throw new NotFoundException('Courseware access link expired');
    const row = await this.prisma.coursewareAsset.findFirst({ where: { tenantId: grant.tenantId, id: grant.assetId, active: true } });
    if (!row) throw new NotFoundException('Courseware file is unavailable');
    const version = typeof grant.version === 'number' ? await this.prisma.coursewareAssetVersion.findFirst({ where: { tenantId: grant.tenantId, assetId: row.id, version: grant.version } }) : null;
    if (typeof grant.version === 'number' && !version) throw new NotFoundException('Courseware file is unavailable');
    const externalUrl = version ? version.externalUrl : row.externalUrl;
    if (externalUrl) return { kind: 'external' as const, externalUrl };
    const storageKey = version ? version.storageKey : row.storageKey;
    if (!storageKey) throw new NotFoundException('Courseware file is unavailable');
    const buffer = await this.storage.read(storageKey).catch(() => null);
    if (!buffer) throw new NotFoundException('Courseware file is unavailable');
    return { kind: 'file' as const, buffer, fileName: version?.fileName ?? row.fileName ?? 'courseware', mimeType: version?.mimeType ?? row.mimeType ?? 'application/octet-stream' };
  }

  async assignmentOptions(actor: ActorContext) {
    this.require(actor, 'learning.assign');
    const scope = await this.scopes.where(actor, 'learning.assign');
    const where: Prisma.EmployeeWhereInput = { AND: [scope, { tenantId: actor.tenantId, status: { in: ['PRE_ONBOARDING', 'ACTIVE', 'PENDING_EXIT'] } }] };
    const [orgUnitGroups, positionGroups, supervisorGroups, virtualOrgGroups, competencies] = await Promise.all([
      this.prisma.employee.groupBy({ by: ['orgUnitId'], where }),
      this.prisma.employee.groupBy({ by: ['positionId'], where }),
      this.prisma.employee.groupBy({ by: ['supervisorUserId'], where: { AND: [where, { supervisorUserId: { not: null } }] } }),
      this.prisma.virtualOrgMembership.groupBy({ by: ['virtualOrgId'], where: { tenantId: actor.tenantId, cancelledAt: null, ...effectiveAt(new Date()), virtualOrg: { tenantId: actor.tenantId, active: true }, employee: where } }),
      this.prisma.competency.findMany({ where: { tenantId: actor.tenantId, active: true }, select: { id: true, code: true, name: true, maxLevel: true }, orderBy: [{ code: 'asc' }, { id: 'asc' }], take: 200 }),
    ]);
    const [orgUnits, positions, supervisors, virtualOrgs] = await Promise.all([
      this.prisma.orgUnit.findMany({ where: { tenantId: actor.tenantId, id: { in: orgUnitGroups.map(row => row.orgUnitId) } }, select: { id: true, code: true, name: true }, orderBy: [{ name: 'asc' }, { id: 'asc' }] }),
      this.prisma.position.findMany({ where: { tenantId: actor.tenantId, id: { in: positionGroups.map(row => row.positionId) } }, select: { id: true, code: true, title: true, orgUnit: { select: { name: true } } }, orderBy: [{ code: 'asc' }, { id: 'asc' }] }),
      this.prisma.user.findMany({ where: { tenantId: actor.tenantId, id: { in: supervisorGroups.flatMap(row => row.supervisorUserId ? [row.supervisorUserId] : []) } }, select: { id: true, displayName: true }, orderBy: [{ displayName: 'asc' }, { id: 'asc' }] }),
      this.prisma.virtualOrg.findMany({ where: { tenantId: actor.tenantId, active: true, id: { in: virtualOrgGroups.map(row => row.virtualOrgId) } }, select: { id: true, code: true, name: true, type: true }, orderBy: [{ name: 'asc' }, { id: 'asc' }] }),
    ]);
    return { orgUnits, positions, supervisors, virtualOrgs, competencies };
  }

  async listCourses(actor: ActorContext) {
    this.require(actor, 'learning.read');
    const manage = this.hasTenantScope(actor, 'learning.course_manage');
    const courses = await this.prisma.learningCourse.findMany({ where: { tenantId: actor.tenantId, ...(manage ? {} : { status: 'PUBLISHED' }) }, orderBy: { updatedAt: 'desc' }, take: 200 });
    const versions = courses.length ? await this.prisma.learningCourseVersion.findMany({ where: { tenantId: actor.tenantId, courseId: { in: courses.map(course => course.id) }, ...(manage ? {} : { publishedAt: { not: null } }) }, include: { competencyOutcomes: { include: { competency: { select: { id: true, code: true, name: true, maxLevel: true } } } } }, orderBy: { version: 'desc' } }) : [];
    const byCourse = new Map<string, typeof versions[number]>();
    for (const version of versions) if (!byCourse.has(version.courseId)) byCourse.set(version.courseId, version);
    const ownAssignments = !manage && actor.employeeId && versions.length ? await this.prisma.learningAssignment.findMany({ where: { tenantId: actor.tenantId, employeeId: actor.employeeId, courseVersionId: { in: versions.map(version => version.id) }, status: { not: 'CANCELLED' } }, select: { courseVersionId: true, status: true } }) : [];
    const assignmentByVersion = new Map(ownAssignments.map(assignment => [assignment.courseVersionId, assignment.status]));
    return courses.map(course => {
      const version = byCourse.get(course.id);
      return { ...course, ...(!manage && version ? { title: version.title, summary: version.summary } : {}), ...(!manage ? { selfLearningStatus: version ? assignmentByVersion.get(version.id) ?? null : null } : {}), versions: version ? [version] : [] };
    });
  }
  async myCredentials(actor: ActorContext) {
    this.require(actor, 'learning.read');
    const tenant = await this.prisma.tenant.findFirstOrThrow({ where: { id: actor.tenantId }, select: { businessTimeZone: true } });
    if (!actor.employeeId || !await this.prisma.employee.findFirst({ where: { tenantId: actor.tenantId, id: actor.employeeId, userId: actor.userId, status: { in: ['ACTIVE', 'PENDING_EXIT'] } }, select: { id: true } })) return { linked: false, businessTimeZone: tenant.businessTimeZone, items: [] };
    const items = await this.prisma.learningCredential.findMany({ where: { tenantId: actor.tenantId, employeeId: actor.employeeId }, select: { id: true, issuedAt: true, expiresAt: true, revokedAt: true, revokeReason: true, snapshot: true, courseVersion: { select: { title: true, version: true } } }, orderBy: [{ issuedAt: 'desc' }, { id: 'desc' }], take: 100 });
    return { linked: true, businessTimeZone: tenant.businessTimeZone, items };
  }
  async competencyEvidenceQueue(actor: ActorContext) {
    this.requireTenant(actor, 'learning.analytics.read');
    const employee = await this.scopes.where(actor, 'learning.analytics.read');
    const items = await this.prisma.learningCompetencyEvidence.findMany({
      where: { tenantId: actor.tenantId, status: 'PENDING', employee },
      select: { id: true, targetLevel: true, createdAt: true, employee: { select: { id: true, employeeNo: true, fullName: true } }, assignment: { select: { id: true, completedAt: true } }, courseVersion: { select: { id: true, title: true, version: true } }, competency: { select: { id: true, code: true, name: true, maxLevel: true } } },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }], take: 200,
    });
    return items;
  }
  async myCompetencyEvidence(actor: ActorContext) {
    this.require(actor, 'learning.read');
    if (!actor.employeeId || !await this.prisma.employee.findFirst({ where: { tenantId: actor.tenantId, id: actor.employeeId, userId: actor.userId, status: { in: ['ACTIVE', 'PENDING_EXIT'] } }, select: { id: true } })) return { linked: false, items: [] };
    const items = await this.prisma.learningCompetencyEvidence.findMany({ where: { tenantId: actor.tenantId, employeeId: actor.employeeId }, select: { id: true, targetLevel: true, status: true, reviewNote: true, createdAt: true, reviewedAt: true, courseVersion: { select: { title: true, version: true } }, competency: { select: { code: true, name: true } }, assessment: { select: { level: true } } }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: 100 });
    return { linked: true, items };
  }
  async reviewCompetencyEvidence(actor: ActorContext, id: string, input: LearningCompetencyEvidenceReviewInput) {
    this.requireTenant(actor, 'learning.analytics.read');
    this.requireTenant(actor, 'organization.update');
    this.requireTenant(actor, 'employees.read_private');
    const employeeScope = await this.scopes.where(actor, 'learning.analytics.read');
    if (input.decision === 'APPROVE' && !input.level) throw new BadRequestException('An assessed competency level is required for approval');
    if (input.decision === 'REJECT' && (!input.note || input.note.trim().length < 3)) throw new BadRequestException('A reason is required when rejecting competency evidence');
    return this.prisma.$transaction(async tx => {
      const evidence = await tx.learningCompetencyEvidence.findFirst({ where: { tenantId: actor.tenantId, id, status: 'PENDING', employee: employeeScope }, include: { employee: { select: { id: true, userId: true } }, courseVersion: { select: { title: true, version: true } }, competency: { select: { id: true, name: true, maxLevel: true, active: true } } } });
      if (!evidence) throw new NotFoundException('Pending competency evidence not found');
      if (evidence.employee.userId === actor.userId) throw new ForbiddenException('Learners cannot review their own competency evidence');
      const now = new Date();
      let assessmentId: string | null = null;
      if (input.decision === 'APPROVE') {
        if (!evidence.competency.active || !input.level || input.level > evidence.competency.maxLevel) throw new BadRequestException('Assessed level must be within the active competency scale');
        const evidenceText = `Completed course: ${evidence.courseVersion.title} (v${evidence.courseVersion.version}); target level ${evidence.targetLevel}.${input.note?.trim() ? ` Reviewer note: ${input.note.trim()}` : ''}`;
        const assessment = await tx.competencyAssessment.create({ data: { tenantId: actor.tenantId, employeeId: evidence.employeeId, competencyId: evidence.competencyId, level: input.level, evidence: evidenceText.slice(0, 2000), assessorUserId: actor.userId, assessedAt: now } });
        assessmentId = assessment.id;
      }
      const status = input.decision === 'APPROVE' ? 'APPROVED' : 'REJECTED';
      const updated = await tx.learningCompetencyEvidence.update({ where: { tenantId_id: { tenantId: actor.tenantId, id } }, data: { status, reviewNote: input.note?.trim() || null, reviewedByUserId: actor.userId, reviewedAt: now, assessmentId } });
      await tx.auditLog.create({ data: { tenantId: actor.tenantId, actorUserId: actor.userId, action: `learning.competency_evidence.${input.decision.toLowerCase()}`, resourceType: 'learning_competency_evidence', resourceId: id, summary: JSON.stringify({ employeeId: evidence.employeeId, assignmentId: evidence.assignmentId, competencyId: evidence.competencyId, assessmentId, level: input.level ?? null }) } });
      return updated;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }
  async listCredentials(actor: ActorContext) {
    this.requireTenant(actor, 'learning.analytics.read');
    const scope = await this.scopes.where(actor, 'learning.analytics.read');
    const items = await this.prisma.learningCredential.findMany({ where: { tenantId: actor.tenantId, employee: scope }, select: { id: true, issuedAt: true, expiresAt: true, revokedAt: true, revokeReason: true, snapshot: true, employee: { select: { id: true, employeeNo: true, fullName: true } }, courseVersion: { select: { title: true, version: true } } }, orderBy: [{ expiresAt: 'asc' }, { issuedAt: 'desc' }], take: 500 });
    const tenant = await this.prisma.tenant.findFirstOrThrow({ where: { id: actor.tenantId }, select: { businessTimeZone: true } });
    return items.map(item => ({ ...item, businessTimeZone: tenant.businessTimeZone }));
  }
  async revokeCredential(actor: ActorContext, id: string, reason: string) {
    this.requireTenant(actor, 'learning.analytics.read');
    const normalizedReason = reason.trim();
    if (normalizedReason.length < 3) throw new BadRequestException('Revocation reason must contain at least 3 characters');
    const scope = await this.scopes.where(actor, 'learning.analytics.read');
    return this.prisma.$transaction(async tx => {
      const credential = await tx.learningCredential.findFirst({ where: { tenantId: actor.tenantId, id, employee: scope } });
      if (!credential) throw new NotFoundException('Learning credential not found');
      if (credential.revokedAt) return credential;
      const revokedAt = new Date();
      const updated = await tx.learningCredential.update({ where: { tenantId_id: { tenantId: actor.tenantId, id } }, data: { revokedAt, revokeReason: normalizedReason } });
      await tx.auditLog.create({ data: { tenantId: actor.tenantId, actorUserId: actor.userId, action: 'learning.credential.revoke', resourceType: 'learning_credential', resourceId: id, summary: JSON.stringify({ reason: normalizedReason }) } });
      return updated;
    });
  }
  async createCourse(actor: ActorContext, input: LearningCourseInput) {
    this.requireTenant(actor, 'learning.course_manage');
    const certificate = this.certificatePolicy(input);
    const competencyOutcomes = await this.validateCompetencyOutcomes(actor.tenantId, input.competencyOutcomes);
    const course = await this.prisma.$transaction(async tx => {
      const created = await tx.learningCourse.create({ data: { tenantId: actor.tenantId, createdByUserId: actor.userId, title: input.title.trim(), summary: input.summary?.trim() || null, category: input.category?.trim() || null } });
      const version = await tx.learningCourseVersion.create({ data: { tenantId: actor.tenantId, courseId: created.id, version: 1, title: created.title, summary: created.summary, estimatedMinutes: input.estimatedMinutes ?? null, ...certificate, activities: input.activities as Prisma.InputJsonValue } });
      if (competencyOutcomes.length) await tx.learningCourseCompetency.createMany({ data: competencyOutcomes.map(outcome => ({ tenantId: actor.tenantId, courseVersionId: version.id, ...outcome })) });
      return created;
    });
    await this.audit(actor, 'learning.course.create', 'learning_course', course.id, { version: 1 });
    return course;
  }
  async updateCourse(actor: ActorContext, id: string, input: LearningCourseInput) {
    this.requireTenant(actor, 'learning.course_manage');
    const certificate = this.certificatePolicy(input);
    const competencyOutcomes = await this.validateCompetencyOutcomes(actor.tenantId, input.competencyOutcomes);
    const updated = await this.prisma.$transaction(async tx => {
      const course = await tx.learningCourse.findFirst({ where: { tenantId: actor.tenantId, id }, select: { id: true, currentVersion: true, status: true } });
      if (!course || course.status === 'ARCHIVED') throw new NotFoundException('Learning course not found');
      const draft = await tx.learningCourseVersion.findFirst({ where: { tenantId: actor.tenantId, courseId: id, version: course.currentVersion } });
      if (draft?.reviewStatus === 'PENDING') throw new ConflictException('A course version under review cannot be edited');
      const version = draft?.publishedAt || draft?.reviewStatus === 'APPROVED' ? course.currentVersion + 1 : course.currentVersion;
      await tx.learningCourseVersion.upsert({ where: { tenantId_courseId_version: { tenantId: actor.tenantId, courseId: id, version } }, create: { tenantId: actor.tenantId, courseId: id, version, title: input.title.trim(), summary: input.summary?.trim() || null, estimatedMinutes: input.estimatedMinutes ?? null, ...certificate, activities: input.activities as Prisma.InputJsonValue }, update: { title: input.title.trim(), summary: input.summary?.trim() || null, estimatedMinutes: input.estimatedMinutes ?? null, ...certificate, activities: input.activities as Prisma.InputJsonValue, reviewStatus: 'NOT_SUBMITTED', submittedForReviewAt: null, submittedByUserId: null, reviewedAt: null, reviewedByUserId: null, reviewComment: null } });
      const savedVersion = await tx.learningCourseVersion.findFirstOrThrow({ where: { tenantId: actor.tenantId, courseId: id, version }, select: { id: true } });
      await tx.learningCourseCompetency.deleteMany({ where: { tenantId: actor.tenantId, courseVersionId: savedVersion.id } });
      if (competencyOutcomes.length) await tx.learningCourseCompetency.createMany({ data: competencyOutcomes.map(outcome => ({ tenantId: actor.tenantId, courseVersionId: savedVersion.id, ...outcome })) });
      return tx.learningCourse.update({ where: { tenantId_id: { tenantId: actor.tenantId, id } }, data: { title: input.title.trim(), summary: input.summary?.trim() || null, category: input.category?.trim() || null, currentVersion: version } });
    });
    await this.audit(actor, 'learning.course.draft.update', 'learning_course', id, { version: updated.currentVersion });
    return updated;
  }
  async publishCourse(actor: ActorContext, id: string) {
    this.requireTenant(actor, 'learning.course_manage');
    const result = await this.prisma.$transaction(async tx => {
      const course = await tx.learningCourse.findFirst({ where: { tenantId: actor.tenantId, id } });
      if (!course) throw new NotFoundException('Learning course not found');
      if (course.status === 'ARCHIVED') throw new ConflictException('Restore the course to draft before publishing it');
      const version = await tx.learningCourseVersion.findFirst({ where: { tenantId: actor.tenantId, courseId: id, version: course.currentVersion } });
      if (!version) throw new NotFoundException('Course draft not found');
      if (version.publishedAt) return version;
      if (version.reviewStatus !== 'APPROVED') throw new ConflictException('The current course version must be approved before publishing');
      const activities = Array.isArray(version.activities) ? version.activities : [];
      const activityObjects = activities.filter((item): item is Prisma.JsonObject => !!item && typeof item === 'object' && !Array.isArray(item));
      if (!activityObjects.length || activityObjects.length !== activities.length || activityObjects.some(activity => typeof activity.id !== 'string' || typeof activity.title !== 'string') || new Set(activityObjects.map(activity => activity.id)).size !== activityObjects.length) throw new BadRequestException('Every course activity needs a unique id and title');
      const assessmentIds = [...new Set(activityObjects.map(activity => activity.assessmentId).filter((value): value is string => typeof value === 'string'))];
      const surveyIds = [...new Set(activityObjects.map(activity => activity.surveyId).filter((value): value is string => typeof value === 'string'))];
      if ([...assessmentIds, ...surveyIds].some(value => !isUuid(value))) throw new BadRequestException('Course activities contain an invalid assessment or survey ID');
      const [assessments, surveys] = await Promise.all([
        assessmentIds.length ? tx.learningAssessment.findMany({ where: { tenantId: actor.tenantId, id: { in: assessmentIds }, published: true }, select: { id: true } }) : Promise.resolve([] as Array<{ id: string }>),
        surveyIds.length ? tx.learningSurvey.findMany({ where: { tenantId: actor.tenantId, id: { in: surveyIds }, published: true }, select: { id: true, anonymous: true } }) : Promise.resolve([] as Array<{ id: string; anonymous: boolean }>),
      ]);
      if (assessments.length !== assessmentIds.length || surveys.length !== surveyIds.length) throw new BadRequestException('Course activities must reference published assessments and surveys in this tenant');
      const anonymousSurveyIds = new Set(surveys.filter(survey => survey.anonymous).map(survey => survey.id));
      if (activityObjects.some(activity => activity.required !== false && typeof activity.surveyId === 'string' && anonymousSurveyIds.has(activity.surveyId))) throw new BadRequestException('Anonymous surveys can only be optional course activities');
      const assetIds = activityObjects.map(activity => activity.assetId).filter((value): value is string => typeof value === 'string');
      const assets = assetIds.length ? await tx.coursewareAsset.findMany({ where: { tenantId: actor.tenantId, id: { in: assetIds }, active: true }, select: { id: true, currentVersion: true, mediaKind: true } }) : [];
      if (assets.length !== new Set(assetIds).size) throw new BadRequestException('Course contains unavailable courseware');
      const publishedAt = new Date();
      const assetVersions = new Map(assets.map(asset => [asset.id, asset.currentVersion]));
      const assetKinds = new Map(assets.map(asset => [asset.id, asset.mediaKind]));
      const snapshottedActivities = activityObjects.map(activity => typeof activity.assetId === 'string' ? { ...activity, assetVersion: assetVersions.get(activity.assetId), assetMediaKind: assetKinds.get(activity.assetId) } : activity);
      await tx.learningCourseVersion.update({ where: { tenantId_id: { tenantId: actor.tenantId, id: version.id } }, data: { activities: snapshottedActivities as Prisma.InputJsonValue, publishedAt } });
      await tx.learningCourse.update({ where: { tenantId_id: { tenantId: actor.tenantId, id } }, data: { status: TrainingCourseStatus.PUBLISHED, publishedAt } });
      return { ...version, publishedAt };
    });
    await this.audit(actor, 'learning.course.publish', 'learning_course', id, { version: result.version });
    return result;
  }
  async submitCourseForReview(actor: ActorContext, id: string) {
    this.requireTenant(actor, 'learning.course_manage');
    return this.prisma.$transaction(async tx => {
      const course = await tx.learningCourse.findFirst({ where: { tenantId: actor.tenantId, id } });
      if (!course || course.status === 'ARCHIVED') throw new NotFoundException('Learning course not found');
      const version = await tx.learningCourseVersion.findFirst({ where: { tenantId: actor.tenantId, courseId: id, version: course.currentVersion } });
      if (!version || version.publishedAt) throw new ConflictException('Only the current unpublished course version can be submitted for review');
      if (version.reviewStatus === 'PENDING') throw new ConflictException('This course version is already under review');
      const activities = Array.isArray(version.activities) ? version.activities : [];
      if (!activities.length || activities.some(item => !jsonObject(item) || typeof item.id !== 'string' || typeof item.title !== 'string') || new Set(activities.map(item => jsonObject(item) ? item.id : null)).size !== activities.length) throw new BadRequestException('Add valid, uniquely identified course activities before review');
      const updated = await tx.learningCourseVersion.update({ where: { tenantId_id: { tenantId: actor.tenantId, id: version.id } }, data: { reviewStatus: 'PENDING', submittedForReviewAt: new Date(), submittedByUserId: actor.userId, reviewedAt: null, reviewedByUserId: null, reviewComment: null } });
      await tx.auditLog.create({ data: { tenantId: actor.tenantId, actorUserId: actor.userId, action: 'learning.course.submit_review', resourceType: 'learning_course_version', resourceId: version.id, summary: JSON.stringify({ courseId: id, version: version.version }) } });
      const reviewers = await tx.user.findMany({ where: { tenantId: actor.tenantId, id: { not: actor.userId }, status: 'ACTIVE', roleAssignments: { some: { role: { active: true, dataScope: DataScope.TENANT, permissions: { some: { permissionCode: 'learning.course_review' } } } } } }, select: { id: true } });
      await writeLocalizedNotifications(tx, reviewers.map(reviewer => ({ tenantId: actor.tenantId, recipientUserId: reviewer.id, eventType: 'LEARNING_COURSE_REVIEW_REQUESTED', businessType: 'LEARNING_COURSE_VERSION', businessId: version.id })));
      return updated;
    });
  }
  async courseReviewQueue(actor: ActorContext) {
    this.requireTenant(actor, 'learning.course_review');
    return this.prisma.learningCourseVersion.findMany({ where: { tenantId: actor.tenantId, reviewStatus: 'PENDING' }, select: { id: true, version: true, title: true, summary: true, activities: true, submittedForReviewAt: true, submittedBy: { select: { displayName: true } }, course: { select: { id: true, title: true } }, competencyOutcomes: { select: { targetLevel: true, required: true, competency: { select: { code: true, name: true } } } } }, orderBy: [{ submittedForReviewAt: 'asc' }, { id: 'asc' }], take: 200 });
  }
  async reviewCourseVersion(actor: ActorContext, id: string, input: LearningCourseReviewInput) {
    this.requireTenant(actor, 'learning.course_review');
    const comment = input.comment?.trim() ?? '';
    if (input.decision === 'REQUEST_CHANGES' && comment.length < 3) throw new BadRequestException('Provide a review comment with at least 3 characters');
    return this.prisma.$transaction(async tx => {
      const version = await tx.learningCourseVersion.findFirst({ where: { tenantId: actor.tenantId, id, reviewStatus: 'PENDING' }, select: { id: true, version: true, submittedByUserId: true, courseId: true } });
      if (!version) throw new NotFoundException('Pending course review not found');
      if (version.submittedByUserId === actor.userId) throw new ForbiddenException('Course submitters cannot review their own submission');
      const reviewStatus = input.decision === 'APPROVE' ? 'APPROVED' : 'CHANGES_REQUESTED';
      const updated = await tx.learningCourseVersion.update({ where: { tenantId_id: { tenantId: actor.tenantId, id } }, data: { reviewStatus, reviewedAt: new Date(), reviewedByUserId: actor.userId, reviewComment: comment || null } });
      await tx.auditLog.create({ data: { tenantId: actor.tenantId, actorUserId: actor.userId, action: `learning.course.review.${input.decision.toLowerCase()}`, resourceType: 'learning_course_version', resourceId: id, summary: JSON.stringify({ courseId: version.courseId, version: version.version, comment }) } });
      if (version.submittedByUserId) await writeLocalizedNotifications(tx, [{ tenantId: actor.tenantId, recipientUserId: version.submittedByUserId, eventType: reviewStatus === 'APPROVED' ? 'LEARNING_COURSE_APPROVED' : 'LEARNING_COURSE_CHANGES_REQUESTED', businessType: 'LEARNING_COURSE_VERSION', businessId: id }]);
      return updated;
    });
  }
  async archiveCourse(actor: ActorContext, id: string) {
    this.requireTenant(actor, 'learning.course_manage');
    return this.prisma.$transaction(async tx => {
      const course = await tx.learningCourse.findFirst({ where: { tenantId: actor.tenantId, id } });
      if (!course) throw new NotFoundException('Learning course not found');
      if (course.status === 'ARCHIVED') return course;
      const [futureSessions, enabledCampaigns, pendingReviews] = await Promise.all([
        tx.learningSession.count({ where: { tenantId: actor.tenantId, courseId: id, status: 'SCHEDULED', startsAt: { gt: new Date() } } }),
        tx.learningCampaign.count({ where: { tenantId: actor.tenantId, enabled: true, courseVersion: { courseId: id } } }),
        tx.learningCourseVersion.count({ where: { tenantId: actor.tenantId, courseId: id, reviewStatus: 'PENDING' } }),
      ]);
      if (futureSessions) throw new ConflictException('Cancel or reschedule future sessions before archiving this course');
      if (enabledCampaigns) throw new ConflictException('Pause enabled learning campaigns before archiving this course');
      if (pendingReviews) throw new ConflictException('Complete pending course reviews before archiving this course');
      const archived = await tx.learningCourse.update({ where: { tenantId_id: { tenantId: actor.tenantId, id } }, data: { status: 'ARCHIVED' } });
      await tx.auditLog.create({ data: { tenantId: actor.tenantId, actorUserId: actor.userId, action: 'learning.course.archive', resourceType: 'learning_course', resourceId: id, summary: JSON.stringify({ previousStatus: course.status }) } });
      return archived;
    });
  }
  async restoreCourse(actor: ActorContext, id: string) {
    this.requireTenant(actor, 'learning.course_manage');
    return this.prisma.$transaction(async tx => {
      const course = await tx.learningCourse.findFirst({ where: { tenantId: actor.tenantId, id } });
      if (!course) throw new NotFoundException('Learning course not found');
      if (course.status !== 'ARCHIVED') return course;
      const currentVersion = await tx.learningCourseVersion.findFirst({ where: { tenantId: actor.tenantId, courseId: id, version: course.currentVersion }, select: { publishedAt: true } });
      const status = currentVersion?.publishedAt ? 'PUBLISHED' : 'DRAFT';
      const restored = await tx.learningCourse.update({ where: { tenantId_id: { tenantId: actor.tenantId, id } }, data: { status } });
      await tx.auditLog.create({ data: { tenantId: actor.tenantId, actorUserId: actor.userId, action: 'learning.course.restore', resourceType: 'learning_course', resourceId: id, summary: JSON.stringify({ status }) } });
      return restored;
    });
  }
  async getCourse(actor: ActorContext, id: string) {
    this.require(actor, 'learning.read');
    const manage = this.hasTenantScope(actor, 'learning.course_manage');
    const course = await this.prisma.learningCourse.findFirst({ where: { tenantId: actor.tenantId, id, ...(manage ? {} : { status: 'PUBLISHED' }) } });
    if (!course) throw new NotFoundException('Learning course not found');
    const version = await this.prisma.learningCourseVersion.findFirst({ where: { tenantId: actor.tenantId, courseId: id, ...(manage ? { version: course.currentVersion } : { publishedAt: { not: null } }) }, include: { competencyOutcomes: { include: { competency: { select: { id: true, code: true, name: true, maxLevel: true } } } } }, orderBy: { version: 'desc' } });
    return { ...course, ...(!manage && version ? { title: version.title, summary: version.summary } : {}), versions: version ? [version] : [] };
  }
  async enrollCourse(actor: ActorContext, courseId: string) {
    this.require(actor, 'learning.read');
    const employeeId = actor.employeeId;
    if (!employeeId || !await this.prisma.employee.findFirst({ where: { tenantId: actor.tenantId, id: employeeId, userId: actor.userId, status: { in: ['ACTIVE', 'PENDING_EXIT'] } }, select: { id: true } })) throw new NotFoundException('Active employee binding not found');
    return this.prisma.$transaction(async tx => {
      const version = await tx.learningCourseVersion.findFirst({ where: { tenantId: actor.tenantId, course: { id: courseId, status: 'PUBLISHED' }, publishedAt: { not: null } }, orderBy: { version: 'desc' } });
      if (!version) throw new NotFoundException('Published course not found');
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${actor.tenantId})::int, hashtext(${`${employeeId}:${version.id}`})::int)`;
      const pathVersions = await tx.learningPathVersion.findMany({ where: { tenantId: actor.tenantId, publishedAt: { not: null }, path: { status: 'PUBLISHED' } }, select: { courses: true } });
      const prerequisites = pathVersions.flatMap(pathVersion => Array.isArray(pathVersion.courses) ? pathVersion.courses : []).filter((step): step is Prisma.JsonObject => jsonObject(step) && step.courseVersionId === version.id).flatMap(step => Array.isArray(step.prerequisiteCourseVersionIds) ? step.prerequisiteCourseVersionIds.filter((id): id is string => typeof id === 'string') : []);
      if (prerequisites.length) {
        const uniquePrerequisites = [...new Set(prerequisites)];
        const completed = await tx.learningAssignment.findMany({ where: { tenantId: actor.tenantId, employeeId, courseVersionId: { in: uniquePrerequisites }, status: 'COMPLETED' }, select: { courseVersionId: true }, distinct: ['courseVersionId'] });
        if (completed.length !== uniquePrerequisites.length) throw new ConflictException('Complete prerequisite courses before enrolling in this course');
      }
      const existing = await tx.learningAssignment.findFirst({ where: { tenantId: actor.tenantId, employeeId, courseVersionId: version.id, status: { not: 'CANCELLED' } }, select: { id: true } });
      if (existing) return tx.learningAssignment.findFirstOrThrow({ where: { tenantId: actor.tenantId, id: existing.id }, select: { id: true, title: true, status: true, dueDate: true, progress: true, version: true, courseVersion: { select: { id: true, courseId: true, version: true, activities: true } } } });
      return tx.learningAssignment.create({ data: { tenantId: actor.tenantId, employeeId, assignedByUserId: actor.userId, courseVersionId: version.id, title: version.title, summary: version.summary, estimatedMinutes: version.estimatedMinutes, assignedAt: new Date() }, select: { id: true, title: true, status: true, dueDate: true, progress: true, version: true, courseVersion: { select: { id: true, courseId: true, version: true, activities: true } } } });
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }

  private async employeeRuleWhere(actor: ActorContext, rule: AssignmentRuleInput['rule']): Promise<Prisma.EmployeeWhereInput> {
    return this.employeeRuleWhereForScope(actor.tenantId, rule, await this.scopes.where(actor, 'learning.assign'));
  }
  private async findRuleAudience(db: Prisma.TransactionClient | PrismaService, tenantId: string, where: Prisma.EmployeeWhereInput, rule: AssignmentRuleInput['rule']) {
    const select = { id: true, userId: true, employeeNo: true, fullName: true, positionId: true, orgUnit: { select: { name: true } }, position: { select: { title: true } } } as const;
    const manualGaps = rule.competencyGaps ?? [];
    const learningHistory = rule.learningHistory ?? [];
    if (!manualGaps.length && !rule.positionProfileGapMode && !learningHistory.length) return db.employee.findMany({ where, select, orderBy: [{ employeeNo: 'asc' }, { id: 'asc' }], take: 1001 });
    const matches: Array<{ id: string; userId: string | null; employeeNo: string; fullName: string; positionId: string; orgUnit: { name: string }; position: { title: string } }> = [];
    const pageSize = 2000;
    const now = new Date();
    let lastEmployee: { id: string; employeeNo: string } | undefined;
    while (matches.length <= 1000) {
      const pageWhere: Prisma.EmployeeWhereInput = lastEmployee ? { AND: [where, { OR: [{ employeeNo: { gt: lastEmployee.employeeNo } }, { employeeNo: lastEmployee.employeeNo, id: { gt: lastEmployee.id } }] }] } : where;
      const page = await db.employee.findMany({ where: pageWhere, select, orderBy: [{ employeeNo: 'asc' }, { id: 'asc' }], take: pageSize });
      if (!page.length) break;
      const profileBindings = rule.positionProfileGapMode ? await db.positionProfileBinding.findMany({
        where: { tenantId, positionId: { in: [...new Set(page.map(employee => employee.positionId))] }, cancelledAt: null, ...effectiveAt(now) },
        select: { positionId: true, profileVersion: { select: { requirements: { where: { required: true }, select: { competencyId: true, targetLevel: true } } } } },
      }) : [];
      const requirementsByPosition = new Map<string, Array<{ competencyId: string; targetLevel: number }>>();
      for (const binding of profileBindings) if (!requirementsByPosition.has(binding.positionId)) requirementsByPosition.set(binding.positionId, binding.profileVersion.requirements);
      const competencyIds = [...new Set([...manualGaps.map(gap => gap.competencyId), ...Array.from(requirementsByPosition.values()).flatMap(requirements => requirements.map(requirement => requirement.competencyId))])];
      const assessments = competencyIds.length ? await db.competencyAssessment.findMany({
        where: { tenantId, employeeId: { in: page.map(employee => employee.id) }, competencyId: { in: competencyIds }, OR: [{ validUntil: null }, { validUntil: { gt: now } }] },
        select: { employeeId: true, competencyId: true, level: true }, orderBy: [{ assessedAt: 'desc' }, { id: 'desc' }],
      }) : [];
      const levelByEmployeeCompetency = new Map<string, number>();
      for (const assessment of assessments) {
        const key = `${assessment.employeeId}:${assessment.competencyId}`;
        if (!levelByEmployeeCompetency.has(key)) levelByEmployeeCompetency.set(key, assessment.level);
      }
      const history = learningHistory.length ? await db.learningAssignment.findMany({
        where: { tenantId, employeeId: { in: page.map(employee => employee.id) }, courseVersionId: { in: [...new Set(learningHistory.map(item => item.courseVersionId))] }, status: { not: 'CANCELLED' } },
        select: { employeeId: true, courseVersionId: true, status: true },
      }) : [];
      const historyByEmployeeVersion = new Map<string, Set<string>>();
      for (const assignment of history) {
        if (!assignment.courseVersionId) continue;
        const key = `${assignment.employeeId}:${assignment.courseVersionId}`;
        const statuses = historyByEmployeeVersion.get(key) ?? new Set<string>();
        statuses.add(assignment.status);
        historyByEmployeeVersion.set(key, statuses);
      }
      for (const employee of page) {
        const manualGapMatch = manualGaps.length
          ? rule.competencyGapMode === 'ALL'
            ? manualGaps.every(gap => (levelByEmployeeCompetency.get(`${employee.id}:${gap.competencyId}`) ?? 0) < gap.belowLevel)
            : manualGaps.some(gap => (levelByEmployeeCompetency.get(`${employee.id}:${gap.competencyId}`) ?? 0) < gap.belowLevel)
          : true;
        const profileRequirements = requirementsByPosition.get(employee.positionId) ?? [];
        const profileGapMatch = rule.positionProfileGapMode
          ? profileRequirements.length > 0 && (rule.positionProfileGapMode === 'ALL'
            ? profileRequirements.every(requirement => (levelByEmployeeCompetency.get(`${employee.id}:${requirement.competencyId}`) ?? 0) < requirement.targetLevel)
            : profileRequirements.some(requirement => (levelByEmployeeCompetency.get(`${employee.id}:${requirement.competencyId}`) ?? 0) < requirement.targetLevel))
          : true;
        const historyMatches = learningHistory.map(item => {
          const statuses = historyByEmployeeVersion.get(`${employee.id}:${item.courseVersionId}`) ?? new Set<string>();
          if (item.status === 'NOT_ASSIGNED') return statuses.size === 0;
          if (item.status === 'NOT_COMPLETED') return !statuses.has('COMPLETED');
          return statuses.has(item.status);
        });
        const learningHistoryMatch = !historyMatches.length || (rule.learningHistoryMode === 'ANY' ? historyMatches.some(Boolean) : historyMatches.every(Boolean));
        if (manualGapMatch && profileGapMatch && learningHistoryMatch) matches.push(employee);
      }
      const last = page.at(-1)!;
      lastEmployee = { id: last.id, employeeNo: last.employeeNo };
      if (page.length < pageSize) break;
    }
    return matches.slice(0, 1001);
  }
  private async tenantWideRuleWhere(tenantId: string, rule: AssignmentRuleInput['rule'], db: Prisma.TransactionClient | PrismaService = this.prisma): Promise<Prisma.EmployeeWhereInput> {
    return this.employeeRuleWhereForScope(tenantId, rule, { tenantId }, db);
  }
  private async employeeRuleWhereForScope(tenantId: string, rule: AssignmentRuleInput['rule'], scope: Prisma.EmployeeWhereInput, db: Prisma.TransactionClient | PrismaService = this.prisma): Promise<Prisma.EmployeeWhereInput> {
    const allowedFields = new Set(['matchMode', 'employeeIds', 'excludedEmployeeIds', 'orgUnitIds', 'excludedOrgUnitIds', 'includeDescendants', 'excludeOrgUnitDescendants', 'positionIds', 'excludedPositionIds', 'virtualOrgIds', 'excludedVirtualOrgIds', 'supervisorUserIds', 'excludedSupervisorUserIds', 'competencyGaps', 'competencyGapMode', 'positionProfileGapMode', 'learningHistory', 'learningHistoryMode', 'statuses', 'hiredFrom', 'hiredTo']);
    if (!jsonObject(rule) || Object.keys(rule).some(field => !allowedFields.has(field))) throw new BadRequestException('Assignment rule contains an unsupported field');
    if (rule.matchMode !== undefined && rule.matchMode !== 'ALL' && rule.matchMode !== 'ANY') throw new BadRequestException('matchMode must be ALL or ANY');
    for (const ids of [rule.employeeIds, rule.excludedEmployeeIds, rule.orgUnitIds, rule.excludedOrgUnitIds, rule.positionIds, rule.excludedPositionIds, rule.virtualOrgIds, rule.excludedVirtualOrgIds, rule.supervisorUserIds, rule.excludedSupervisorUserIds]) if (ids !== undefined && (!Array.isArray(ids) || ids.some(id => !isUuid(id)))) throw new BadRequestException('Assignment rule IDs must be UUID arrays');
    if (rule.employeeIds?.some(id => rule.excludedEmployeeIds?.includes(id))) throw new BadRequestException('An employee cannot be included and excluded by the same assignment rule');
    if (rule.supervisorUserIds?.some(id => rule.excludedSupervisorUserIds?.includes(id))) throw new BadRequestException('A supervisor cannot be included and excluded by the same assignment rule');
    if (rule.virtualOrgIds?.some(id => rule.excludedVirtualOrgIds?.includes(id))) throw new BadRequestException('A virtual organization cannot be included and excluded by the same assignment rule');
    const virtualOrgIds = [...new Set([...(rule.virtualOrgIds ?? []), ...(rule.excludedVirtualOrgIds ?? [])])];
    if (virtualOrgIds.length) {
      const virtualOrgs = await db.virtualOrg.findMany({ where: { tenantId, active: true, id: { in: virtualOrgIds } }, select: { id: true } });
      if (virtualOrgs.length !== virtualOrgIds.length) throw new BadRequestException('Assignment rule references an unavailable virtual organization');
    }
    if (rule.competencyGapMode !== undefined && (!rule.competencyGaps?.length || !['ANY', 'ALL'].includes(rule.competencyGapMode))) throw new BadRequestException('competencyGapMode requires competency gap criteria and must be ANY or ALL');
    if (rule.positionProfileGapMode !== undefined && !['ANY', 'ALL'].includes(rule.positionProfileGapMode)) throw new BadRequestException('positionProfileGapMode must be ANY or ALL');
    if (rule.learningHistoryMode !== undefined && (!rule.learningHistory?.length || !['ANY', 'ALL'].includes(rule.learningHistoryMode))) throw new BadRequestException('learningHistoryMode requires learning history criteria and must be ANY or ALL');
    if (rule.learningHistory !== undefined) {
      if (!Array.isArray(rule.learningHistory) || !rule.learningHistory.length || rule.learningHistory.length > 20 || rule.learningHistory.some(item => !jsonObject(item) || !isUuid(item.courseVersionId) || !['NOT_ASSIGNED', 'NOT_COMPLETED', 'IN_PROGRESS', 'COMPLETED'].includes(item.status)) || new Set(rule.learningHistory.map(item => item.courseVersionId)).size !== rule.learningHistory.length) throw new BadRequestException('Learning history must contain up to 20 unique course versions with a supported status');
      const versions = await db.learningCourseVersion.findMany({ where: { tenantId, id: { in: rule.learningHistory.map(item => item.courseVersionId) }, publishedAt: { not: null } }, select: { id: true } });
      if (versions.length !== rule.learningHistory.length) throw new BadRequestException('Learning history references an unavailable course version');
    }
    if (rule.competencyGaps !== undefined) {
      if (!Array.isArray(rule.competencyGaps) || !rule.competencyGaps.length || rule.competencyGaps.length > 20 || rule.competencyGaps.some(gap => !jsonObject(gap) || !isUuid(gap.competencyId) || !Number.isInteger(gap.belowLevel) || gap.belowLevel < 1 || gap.belowLevel > 100) || new Set(rule.competencyGaps.map(gap => gap.competencyId)).size !== rule.competencyGaps.length) throw new BadRequestException('Competency gaps must contain up to 20 unique competencies with valid target levels');
      const competencies = await db.competency.findMany({ where: { tenantId, active: true, id: { in: rule.competencyGaps.map(gap => gap.competencyId) } }, select: { id: true, maxLevel: true } });
      if (competencies.length !== rule.competencyGaps.length || rule.competencyGaps.some(gap => gap.belowLevel > (competencies.find(item => item.id === gap.competencyId)?.maxLevel ?? 0))) throw new BadRequestException('Competency gap levels must be within each active competency scale');
    }
    if (rule.includeDescendants !== undefined && typeof rule.includeDescendants !== 'boolean') throw new BadRequestException('includeDescendants must be a boolean');
    if (rule.excludeOrgUnitDescendants !== undefined && typeof rule.excludeOrgUnitDescendants !== 'boolean') throw new BadRequestException('excludeOrgUnitDescendants must be a boolean');
    if (rule.statuses !== undefined && (!Array.isArray(rule.statuses) || !rule.statuses.length || rule.statuses.some(status => !['PRE_ONBOARDING', 'ACTIVE', 'PENDING_EXIT'].includes(status)))) throw new BadRequestException('Assignment rule must include one or more supported employee statuses');
    const statuses: EmployeeStatus[] = rule.statuses ? rule.statuses as EmployeeStatus[] : [EmployeeStatus.ACTIVE, EmployeeStatus.PENDING_EXIT];
    if (!statuses.length) throw new BadRequestException('Assignment rule has no eligible employee statuses');
    if (rule.hiredFrom && !validDateOnly(rule.hiredFrom) || rule.hiredTo && !validDateOnly(rule.hiredTo)) throw new BadRequestException('Hire dates must use valid YYYY-MM-DD dates');
    if (rule.hiredFrom && rule.hiredTo && rule.hiredFrom > rule.hiredTo) throw new BadRequestException('Hire date start must be on or before hire date end');
    let orgUnitIds = rule.orgUnitIds;
    let excludedOrgUnitIds = rule.excludedOrgUnitIds;
    if ((rule.includeDescendants && orgUnitIds?.length) || (rule.excludeOrgUnitDescendants && excludedOrgUnitIds?.length)) {
      const units = await db.orgUnitVersion.findMany({ where: { tenantId, active: true, recordedTo: null, AND: [effectiveAt(new Date())] }, select: { orgUnitId: true, parentOrgUnitId: true } });
      const children = new Map<string, string[]>();
      for (const unit of units) if (unit.parentOrgUnitId) children.set(unit.parentOrgUnitId, [...(children.get(unit.parentOrgUnitId) ?? []), unit.orgUnitId]);
      const expand = (ids: string[]) => {
        const visible = new Set(ids), pending = [...ids];
        while (pending.length) for (const child of children.get(pending.pop()!) ?? []) if (!visible.has(child)) { visible.add(child); pending.push(child); }
        return [...visible];
      };
      if (rule.includeDescendants && orgUnitIds?.length) orgUnitIds = expand(orgUnitIds);
      if (rule.excludeOrgUnitDescendants && excludedOrgUnitIds?.length) excludedOrgUnitIds = expand(excludedOrgUnitIds);
    }
    const criteria: Prisma.EmployeeWhereInput[] = [];
    if (rule.employeeIds?.length) criteria.push({ id: { in: rule.employeeIds } });
    if (orgUnitIds?.length) criteria.push({ orgUnitId: { in: orgUnitIds } });
    if (rule.positionIds?.length) criteria.push({ positionId: { in: rule.positionIds } });
    if (rule.supervisorUserIds?.length) criteria.push({ supervisorUserId: { in: rule.supervisorUserIds } });
    const now = new Date();
    const membershipWhere = (ids: string[]) => ({ tenantId, virtualOrgId: { in: ids }, cancelledAt: null, ...effectiveAt(now), virtualOrg: { tenantId, active: true } });
    if (rule.virtualOrgIds?.length) criteria.push({ virtualOrgMembership_employee: { some: membershipWhere(rule.virtualOrgIds) } });
    if (rule.hiredFrom || rule.hiredTo) criteria.push({ hireDate: { ...(rule.hiredFrom ? { gte: new Date(`${rule.hiredFrom}T00:00:00Z`) } : {}), ...(rule.hiredTo ? { lte: new Date(`${rule.hiredTo}T23:59:59.999Z`) } : {}) } });
    const restrictions: Prisma.EmployeeWhereInput[] = [];
    if (rule.excludedEmployeeIds?.length) restrictions.push({ id: { notIn: rule.excludedEmployeeIds } });
    if (excludedOrgUnitIds?.length) restrictions.push({ orgUnitId: { notIn: excludedOrgUnitIds } });
    if (rule.excludedPositionIds?.length) restrictions.push({ positionId: { notIn: rule.excludedPositionIds } });
    if (rule.excludedSupervisorUserIds?.length) restrictions.push({ supervisorUserId: { notIn: rule.excludedSupervisorUserIds } });
    if (rule.excludedVirtualOrgIds?.length) restrictions.push({ virtualOrgMembership_employee: { none: membershipWhere(rule.excludedVirtualOrgIds) } });
    const selectedCriteria = criteria.length ? [rule.matchMode === 'ANY' ? { OR: criteria } : { AND: criteria }] : [];
    return { AND: [scope, { tenantId, status: { in: statuses } }, ...restrictions, ...selectedCriteria] };
  }
  async previewAssignment(actor: ActorContext, input: AssignmentRuleInput) {
    this.require(actor, 'learning.assign');
    const version = await this.prisma.learningCourseVersion.findFirst({ where: { tenantId: actor.tenantId, id: input.courseVersionId, publishedAt: { not: null } }, select: { id: true, title: true } });
    if (!version) throw new NotFoundException('Published course version not found');
    const where = await this.employeeRuleWhere(actor, input.rule);
    const employees = await this.findRuleAudience(this.prisma, actor.tenantId, where, input.rule);
    const selectedStatuses = input.rule.statuses ?? ['ACTIVE', 'PENDING_EXIT'];
    const matchReasons = [
      'LEARNING_ASSIGN_SCOPE',
      ...(selectedStatuses.includes('PRE_ONBOARDING') ? ['ELIGIBLE_STATUS_PRE_ONBOARDING'] : []),
      ...(selectedStatuses.includes('ACTIVE') ? ['ELIGIBLE_STATUS_ACTIVE'] : []),
      ...(selectedStatuses.includes('PENDING_EXIT') ? ['ELIGIBLE_STATUS_PENDING_EXIT'] : []),
      ...(input.rule.employeeIds?.length ? ['SELECTED_EMPLOYEE'] : []),
      ...(input.rule.excludedEmployeeIds?.length ? ['EXCLUDED_EMPLOYEES'] : []),
      ...(input.rule.orgUnitIds?.length ? [input.rule.includeDescendants ? 'ORG_UNIT_AND_DESCENDANTS' : 'ORG_UNIT'] : []),
      ...(input.rule.excludedOrgUnitIds?.length ? [input.rule.excludeOrgUnitDescendants ? 'EXCLUDED_ORG_UNITS_AND_DESCENDANTS' : 'EXCLUDED_ORG_UNITS'] : []),
      ...(input.rule.positionIds?.length ? ['POSITION'] : []),
      ...(input.rule.excludedPositionIds?.length ? ['EXCLUDED_POSITIONS'] : []),
      ...(input.rule.virtualOrgIds?.length ? ['VIRTUAL_ORG'] : []),
      ...(input.rule.excludedVirtualOrgIds?.length ? ['EXCLUDED_VIRTUAL_ORGS'] : []),
      ...(input.rule.supervisorUserIds?.length ? ['SUPERVISOR'] : []),
      ...(input.rule.excludedSupervisorUserIds?.length ? ['EXCLUDED_SUPERVISORS'] : []),
      ...(input.rule.hiredFrom || input.rule.hiredTo ? ['HIRE_DATE_RANGE'] : []),
      ...(input.rule.competencyGaps?.length ? ['COMPETENCY_GAPS'] : []),
      ...(input.rule.positionProfileGapMode ? ['POSITION_PROFILE_GAPS'] : []),
      ...(input.rule.learningHistory?.length ? ['LEARNING_HISTORY'] : []),
      ...(input.rule.employeeIds?.length || input.rule.orgUnitIds?.length || input.rule.positionIds?.length || input.rule.virtualOrgIds?.length || input.rule.supervisorUserIds?.length || input.rule.hiredFrom || input.rule.hiredTo ? [input.rule.matchMode === 'ANY' ? 'MATCH_ANY_SELECTED_CRITERION' : 'MATCH_ALL_SELECTED_CRITERIA'] : []),
      ...(!input.rule.employeeIds?.length && !input.rule.orgUnitIds?.length && !input.rule.positionIds?.length && !input.rule.virtualOrgIds?.length && !input.rule.supervisorUserIds?.length && !input.rule.hiredFrom && !input.rule.hiredTo && !input.rule.competencyGaps?.length && !input.rule.positionProfileGapMode && !input.rule.learningHistory?.length ? ['ALL_ELIGIBLE_IN_SCOPE'] : []),
    ];
    return { course: version, matchedCount: employees.length, tooManyMatches: employees.length > 1000, matchReasons, employees: employees.slice(0, 1000) };
  }
  async assignCourse(actor: ActorContext, input: AssignmentRuleInput) {
    this.require(actor, 'learning.assign');
    const reminderOffsets = normalizeLearningReminderOffsets(input.reminderOffsets);
    const dueDate = input.dueDate ? new Date(`${input.dueDate}T00:00:00Z`) : null;
    if (input.dueDate && (!/^\d{4}-\d{2}-\d{2}$/.test(input.dueDate) || !Number.isFinite(dueDate?.getTime()))) throw new BadRequestException('dueDate must use YYYY-MM-DD');
    const where = await this.employeeRuleWhere(actor, input.rule);
    return this.prisma.$transaction(async tx => {
      const version = await tx.learningCourseVersion.findFirst({ where: { tenantId: actor.tenantId, id: input.courseVersionId, publishedAt: { not: null } }, include: { course: true } });
      if (!version) throw new NotFoundException('Published course version not found');
      const employees = await this.findRuleAudience(tx, actor.tenantId, where, input.rule);
      if (employees.length > 1000) throw new BadRequestException('Assignment rule matches more than 1000 employees; narrow the rule');
      const run = await tx.learningAssignmentRun.create({ data: { tenantId: actor.tenantId, courseVersionId: version.id, createdByUserId: actor.userId, rule: input.rule as Prisma.InputJsonValue, dueDate, matchedCount: employees.length } });
      if (employees.length) await tx.learningAssignmentRecipient.createMany({ data: employees.map(employee => ({ tenantId: actor.tenantId, runId: run.id, employeeId: employee.id })) });
      const assignments = employees.length ? await tx.learningAssignment.createManyAndReturn({ data: employees.map(employee => ({ tenantId: actor.tenantId, employeeId: employee.id, assignedByUserId: actor.userId, courseVersionId: version.id, title: version.title, summary: version.summary, dueDate, estimatedMinutes: version.estimatedMinutes, reminderOffsets, assignedAt: new Date() })), select: { id: true } }) : [];
      await createLearningReminderPlans(tx, assignments.map(assignment => ({ tenantId: actor.tenantId, id: assignment.id, dueDate, reminderOffsets })));
      return run;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }
  async nominate(actor: ActorContext, input: LearningNominationInput) {
    this.require(actor, 'learning.assign');
    const reminderOffsets = normalizeLearningReminderOffsets(input.reminderOffsets);
    const dueDate = input.dueDate ? new Date(`${input.dueDate}T00:00:00.000Z`) : null;
    if (input.dueDate && (!/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(input.dueDate) || !Number.isFinite(dueDate?.getTime()) || dueDate?.toISOString().slice(0, 10) !== input.dueDate)) throw new BadRequestException('dueDate must be a valid YYYY-MM-DD date');
    const employeeScope = await this.scopes.where(actor, 'learning.assign');
    const rationale = input.rationale.trim();
    if (rationale.length < 3) throw new BadRequestException('A nomination rationale is required');
    try {
      return await this.prisma.$transaction(async tx => {
        await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${actor.tenantId})::int, hashtext(${`${input.employeeId}:${input.courseVersionId}`})::int)`;
        const [employee, courseVersion] = await Promise.all([
          tx.employee.findFirst({ where: { AND: [employeeScope, { tenantId: actor.tenantId, id: input.employeeId, status: { in: ['ACTIVE', 'PENDING_EXIT'] } }] }, select: { id: true } }),
          tx.learningCourseVersion.findFirst({ where: { tenantId: actor.tenantId, id: input.courseVersionId, publishedAt: { not: null }, course: { status: 'PUBLISHED' } }, select: { id: true } }),
        ]);
        if (!employee) throw new NotFoundException('Eligible employee not found in the current learning assignment scope');
        if (!courseVersion) throw new NotFoundException('Published course version not found');
        const [activeAssignment, pendingNomination] = await Promise.all([
          tx.learningAssignment.findFirst({ where: { tenantId: actor.tenantId, employeeId: employee.id, courseVersionId: courseVersion.id, status: { in: ['ASSIGNED', 'IN_PROGRESS'] } }, select: { id: true } }),
          tx.learningNomination.findFirst({ where: { tenantId: actor.tenantId, employeeId: employee.id, courseVersionId: courseVersion.id, status: 'PENDING' }, select: { id: true } }),
        ]);
        if (activeAssignment) throw new ConflictException('This employee already has an active assignment for the selected course version');
        if (pendingNomination) throw new ConflictException('This employee already has a pending nomination for the selected course version');
        const workflowId = randomUUID();
        const nomination = await tx.learningNomination.create({ data: { tenantId: actor.tenantId, employeeId: employee.id, courseVersionId: courseVersion.id, requestedByUserId: actor.userId, workflowId, dueDate, reminderOffsets, rationale } });
        const workflow = await this.workflows.startInTransaction(tx, actor, BusinessType.LEARNING_NOMINATION, nomination.id, workflowId);
        const routedTasks = await tx.workflowTask.count({ where: { tenantId: actor.tenantId, instanceId: workflow.id, status: 'PENDING' } });
        if (!routedTasks) throw new BadRequestException('No eligible approver was found for the learning nomination workflow');
        await tx.auditLog.create({ data: { tenantId: actor.tenantId, actorUserId: actor.userId, action: 'learning.nomination.submit', resourceType: 'learning_nomination', resourceId: nomination.id, summary: JSON.stringify({ employeeId: employee.id, courseVersionId: courseVersion.id, dueDate }) } });
        return nomination;
      }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && ['P2002', 'P2034'].includes(error.code)) throw new ConflictException('A nomination for this employee and course version was submitted concurrently; refresh the list');
      throw error;
    }
  }
  async listNominations(actor: ActorContext) {
    this.require(actor, 'learning.assign');
    const employee = await this.scopes.where(actor, 'learning.assign');
    const items = await this.prisma.learningNomination.findMany({ where: { tenantId: actor.tenantId, employee }, select: { id: true, status: true, dueDate: true, rationale: true, reviewNote: true, createdAt: true, reviewedAt: true, requestedByUserId: true, employee: { select: { id: true, employeeNo: true, fullName: true } }, courseVersion: { select: { id: true, title: true, version: true } }, requestedBy: { select: { displayName: true } } }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: 200 });
    return items.map(({ requestedByUserId, ...item }) => ({ ...item, canWithdraw: item.status === 'PENDING' && requestedByUserId === actor.userId }));
  }
  async myNominations(actor: ActorContext) {
    this.require(actor, 'learning.read');
    const employee = actor.employeeId ? await this.prisma.employee.findFirst({ where: { tenantId: actor.tenantId, id: actor.employeeId, userId: actor.userId, status: { in: ['ACTIVE', 'PENDING_EXIT'] } }, select: { id: true } }) : null;
    if (!employee) return { linked: false, items: [] };
    const items = await this.prisma.learningNomination.findMany({ where: { tenantId: actor.tenantId, employeeId: employee.id }, select: { id: true, status: true, dueDate: true, rationale: true, reviewNote: true, createdAt: true, reviewedAt: true, courseVersion: { select: { title: true, version: true } } }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: 100 });
    return { linked: true, items };
  }
  async withdrawNomination(actor: ActorContext, id: string) {
    this.require(actor, 'learning.assign');
    const employeeScope = await this.scopes.where(actor, 'learning.assign');
    return this.prisma.$transaction(async tx => {
      const nomination = await tx.learningNomination.findFirst({ where: { AND: [{ tenantId: actor.tenantId, id, requestedByUserId: actor.userId, status: 'PENDING' }, { employee: { is: employeeScope } }] }, select: { id: true, workflowId: true } });
      if (!nomination) throw new NotFoundException('Pending nomination not found in the current learning assignment scope');
      await this.workflows.withdrawInTransaction(tx, actor, BusinessType.LEARNING_NOMINATION, nomination.id, nomination.workflowId);
      const updated = await tx.learningNomination.updateMany({ where: { tenantId: actor.tenantId, id: nomination.id, status: 'PENDING' }, data: { status: 'CANCELLED' } });
      if (!updated.count) throw new ConflictException('Learning nomination changed before it could be withdrawn');
      await tx.auditLog.create({ data: { tenantId: actor.tenantId, actorUserId: actor.userId, action: 'learning.nomination.cancelled', resourceType: 'learning_nomination', resourceId: nomination.id, summary: JSON.stringify({ workflowId: nomination.workflowId }) } });
      return { id: nomination.id, status: 'CANCELLED' as const };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }
  async createCampaign(actor: ActorContext, input: LearningCampaignInput) {
    this.require(actor, 'learning.assign');
    const startsAt = new Date(input.startsAt), endsAt = input.endsAt ? new Date(input.endsAt) : null;
    if (!Number.isFinite(startsAt.getTime()) || endsAt && (!Number.isFinite(endsAt.getTime()) || endsAt <= startsAt)) throw new BadRequestException('Campaign dates are invalid');
    const reminderOffsets = normalizeLearningReminderOffsets(input.reminderOffsets);
    if (input.audienceMode === 'DYNAMIC' && !this.hasTenantScope(actor, 'learning.assign')) throw new ForbiddenException('Dynamic campaigns require tenant-wide learning assignment scope');
    const version = await this.prisma.learningCourseVersion.findFirst({ where: { tenantId: actor.tenantId, id: input.courseVersionId, publishedAt: { not: null }, course: { status: 'PUBLISHED' } }, select: { id: true } });
    if (!version) throw new NotFoundException('Published course version not found');
    const where = await this.employeeRuleWhere(actor, input.rule);
    const employees = await this.findRuleAudience(this.prisma, actor.tenantId, where, input.rule);
    if (employees.length > 1000) throw new BadRequestException('Campaign audience exceeds 1000 employees; narrow the rule');
    let snapshotEmployeeIds: string[] | undefined;
    if (input.audienceMode === 'SNAPSHOT') {
      if (!employees.length) throw new BadRequestException('Campaign audience is empty');
      snapshotEmployeeIds = employees.map(employee => employee.id);
    }
    const campaign = await this.prisma.learningCampaign.create({ data: {
      tenantId: actor.tenantId, courseVersionId: version.id, createdByUserId: actor.userId,
      rule: input.rule as Prisma.InputJsonValue, audienceMode: input.audienceMode,
      ...(snapshotEmployeeIds ? { snapshotEmployeeIds: snapshotEmployeeIds as Prisma.InputJsonValue } : {}),
      startsAt, repeatEveryDays: input.repeatEveryDays ?? null, endsAt, dueDays: input.dueDays, reminderOffsets, nextRunAt: startsAt,
    } });
    await this.audit(actor, 'learning.campaign.create', 'learning_campaign', campaign.id, { audienceMode: campaign.audienceMode, repeatEveryDays: campaign.repeatEveryDays, startsAt: campaign.startsAt.toISOString() });
    const { snapshotEmployeeIds: _snapshot, ...publicCampaign } = campaign;
    return publicCampaign;
  }
  async listCampaigns(actor: ActorContext) {
    this.require(actor, 'learning.assign');
    const tenantWide = this.hasTenantScope(actor, 'learning.assign');
    return this.prisma.learningCampaign.findMany({
      where: { tenantId: actor.tenantId, ...(tenantWide ? {} : { createdByUserId: actor.userId }) },
      select: { id: true, rule: true, audienceMode: true, startsAt: true, nextRunAt: true, lastRunAt: true, lastError: true, repeatEveryDays: true, endsAt: true, dueDays: true, reminderOffsets: true, enabled: true, createdAt: true, courseVersion: { select: { title: true, version: true, course: { select: { title: true } } } }, runs: { take: 1, orderBy: { createdAt: 'desc' }, select: { createdAt: true, scheduledAt: true, matchedCount: true } }, _count: { select: { runs: true } } },
      orderBy: [{ enabled: 'desc' }, { nextRunAt: 'asc' }], take: 200,
    });
  }
  async listAudienceSegments(actor: ActorContext) {
    this.require(actor, 'learning.assign');
    const tenantWide = this.hasTenantScope(actor, 'learning.assign');
    return this.prisma.learningAudienceSegment.findMany({
      where: { tenantId: actor.tenantId, ...(tenantWide ? {} : { createdByUserId: actor.userId }) },
      select: { id: true, name: true, rule: true, createdAt: true, updatedAt: true },
      orderBy: [{ name: 'asc' }, { id: 'asc' }], take: 200,
    });
  }
  async createAudienceSegment(actor: ActorContext, input: LearningAudienceSegmentInput) {
    this.require(actor, 'learning.assign');
    const name = input.name.trim();
    if (!name) throw new BadRequestException('Audience segment name is required');
    await this.employeeRuleWhere(actor, input.rule);
    try {
      const segment = await this.prisma.learningAudienceSegment.create({ data: { tenantId: actor.tenantId, name, rule: input.rule as Prisma.InputJsonValue, createdByUserId: actor.userId }, select: { id: true, name: true, rule: true, createdAt: true, updatedAt: true } });
      await this.audit(actor, 'learning.audience_segment.create', 'learning_audience_segment', segment.id, {});
      return segment;
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') throw new ConflictException('An audience segment with this name already exists');
      throw error;
    }
  }
  async updateAudienceSegment(actor: ActorContext, id: string, input: LearningAudienceSegmentInput) {
    this.require(actor, 'learning.assign');
    const tenantWide = this.hasTenantScope(actor, 'learning.assign');
    const segment = await this.prisma.learningAudienceSegment.findFirst({ where: { tenantId: actor.tenantId, id, ...(tenantWide ? {} : { createdByUserId: actor.userId }) }, select: { id: true } });
    if (!segment) throw new NotFoundException('Audience segment not found');
    const name = input.name.trim();
    if (!name) throw new BadRequestException('Audience segment name is required');
    await this.employeeRuleWhere(actor, input.rule);
    try {
      const updated = await this.prisma.learningAudienceSegment.update({ where: { tenantId_id: { tenantId: actor.tenantId, id } }, data: { name, rule: input.rule as Prisma.InputJsonValue }, select: { id: true, name: true, rule: true, createdAt: true, updatedAt: true } });
      await this.audit(actor, 'learning.audience_segment.update', 'learning_audience_segment', id, {});
      return updated;
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') throw new ConflictException('An audience segment with this name already exists');
      throw error;
    }
  }
  async deleteAudienceSegment(actor: ActorContext, id: string) {
    this.require(actor, 'learning.assign');
    const tenantWide = this.hasTenantScope(actor, 'learning.assign');
    const deleted = await this.prisma.learningAudienceSegment.deleteMany({ where: { tenantId: actor.tenantId, id, ...(tenantWide ? {} : { createdByUserId: actor.userId }) } });
    if (!deleted.count) throw new NotFoundException('Audience segment not found');
    await this.audit(actor, 'learning.audience_segment.delete', 'learning_audience_segment', id, {});
    return { id, deleted: true };
  }
  async setCampaignEnabled(actor: ActorContext, campaignId: string, enabled: boolean) {
    this.require(actor, 'learning.assign');
    const tenantWide = this.hasTenantScope(actor, 'learning.assign');
    const campaign = await this.prisma.learningCampaign.findFirst({ where: { tenantId: actor.tenantId, id: campaignId, ...(tenantWide ? {} : { createdByUserId: actor.userId }) } });
    if (!campaign) throw new NotFoundException('Learning campaign not found');
    if (enabled && campaign.endsAt && campaign.endsAt <= new Date()) throw new ConflictException('Campaign has expired');
    if (enabled && !campaign.repeatEveryDays && campaign.lastRunAt) throw new ConflictException('A completed one-time campaign cannot be resumed');
    const updated = await this.prisma.learningCampaign.update({ where: { tenantId_id: { tenantId: actor.tenantId, id: campaignId } }, data: { enabled } });
    await this.audit(actor, enabled ? 'learning.campaign.resume' : 'learning.campaign.pause', 'learning_campaign', campaignId, { nextRunAt: updated.nextRunAt.toISOString() });
    return updated;
  }
  async dispatchDueCampaigns(now = new Date()) {
    return this.prisma.$transaction(async tx => {
      const lock = await tx.$queryRaw<Array<{ locked: boolean }>>`SELECT pg_try_advisory_xact_lock(781244001) AS locked`;
      if (!lock[0]?.locked) return 0;
      const campaigns = await tx.learningCampaign.findMany({ where: { enabled: true, nextRunAt: { lte: now } }, include: { tenant: { select: { businessTimeZone: true } } }, orderBy: [{ nextRunAt: 'asc' }, { id: 'asc' }], take: 50 });
      let dispatched = 0;
      for (const campaign of campaigns) {
        const scheduledAt = campaign.nextRunAt;
        if (campaign.endsAt && campaign.endsAt < now) {
          await tx.learningCampaign.update({ where: { tenantId_id: { tenantId: campaign.tenantId, id: campaign.id } }, data: { enabled: false, lastError: 'Campaign passed its end time' } });
          continue;
        }
        if (!jsonObject(campaign.rule)) {
          await tx.learningCampaign.update({ where: { tenantId_id: { tenantId: campaign.tenantId, id: campaign.id } }, data: { enabled: false, lastError: 'Audience rule is invalid' } });
          continue;
        }
        const rule = campaign.rule as AssignmentRuleInput['rule'];
        const where = campaign.audienceMode === 'DYNAMIC'
          ? await this.tenantWideRuleWhere(campaign.tenantId, rule, tx)
          : { tenantId: campaign.tenantId, id: { in: Array.isArray(campaign.snapshotEmployeeIds) ? campaign.snapshotEmployeeIds.filter((id): id is string => typeof id === 'string') : [] }, status: { in: ['PRE_ONBOARDING', 'ACTIVE', 'PENDING_EXIT'] as EmployeeStatus[] } };
        const employees = campaign.audienceMode === 'DYNAMIC'
          ? await this.findRuleAudience(tx, campaign.tenantId, where, rule)
          : await tx.employee.findMany({ where, select: { id: true, userId: true }, take: 1001 });
        if (employees.length > 1000) {
          await tx.learningCampaign.update({ where: { tenantId_id: { tenantId: campaign.tenantId, id: campaign.id } }, data: { enabled: false, lastError: 'Audience exceeded 1000 employees; narrow the rule' } });
          continue;
        }
        const existing = employees.length ? await tx.learningAssignment.findMany({ where: { tenantId: campaign.tenantId, courseVersionId: campaign.courseVersionId, employeeId: { in: employees.map(employee => employee.id) }, status: { in: ['ASSIGNED', 'IN_PROGRESS'] } }, select: { employeeId: true } }) : [];
        const activeIds = new Set(existing.map(item => item.employeeId));
        const recipients = employees.filter(employee => !activeIds.has(employee.id));
        const version = await tx.learningCourseVersion.findFirst({ where: { tenantId: campaign.tenantId, id: campaign.courseVersionId, publishedAt: { not: null }, course: { status: 'PUBLISHED' } } });
        if (!version) {
          await tx.learningCampaign.update({ where: { tenantId_id: { tenantId: campaign.tenantId, id: campaign.id } }, data: { enabled: false, lastError: 'Published course version is unavailable' } });
          continue;
        }
        const dueDate = new Date(`${addCalendarDays(localDate(now, campaign.tenant.businessTimeZone), campaign.dueDays)}T00:00:00.000Z`);
        const run = await tx.learningAssignmentRun.create({ data: { tenantId: campaign.tenantId, courseVersionId: version.id, campaignId: campaign.id, scheduledAt, createdByUserId: campaign.createdByUserId, rule: campaign.rule as Prisma.InputJsonValue, dueDate, matchedCount: recipients.length } });
        if (recipients.length) {
          await tx.learningAssignmentRecipient.createMany({ data: recipients.map(employee => ({ tenantId: campaign.tenantId, runId: run.id, employeeId: employee.id })) });
          const assignments = await tx.learningAssignment.createManyAndReturn({ data: recipients.map(employee => ({ tenantId: campaign.tenantId, employeeId: employee.id, assignedByUserId: campaign.createdByUserId, courseVersionId: version.id, title: version.title, summary: version.summary, dueDate: run.dueDate, estimatedMinutes: version.estimatedMinutes, reminderOffsets: campaign.reminderOffsets, assignedAt: now })), select: { id: true, employeeId: true } });
          await createLearningReminderPlans(tx, assignments.map(assignment => ({ tenantId: campaign.tenantId, id: assignment.id, dueDate: run.dueDate, reminderOffsets: campaign.reminderOffsets })));
          const userByEmployee = new Map(recipients.map(employee => [employee.id, employee.userId]));
          await writeLocalizedNotifications(tx, assignments.filter(assignment => userByEmployee.get(assignment.employeeId)).map(assignment => ({ tenantId: campaign.tenantId, recipientUserId: userByEmployee.get(assignment.employeeId)!, eventType: 'LEARNING_ASSIGNED', businessType: 'LEARNING_ASSIGNMENT', businessId: assignment.id })));
        }
        const nextRunAt = campaign.repeatEveryDays ? new Date(Math.max(scheduledAt.getTime(), now.getTime()) + campaign.repeatEveryDays * 86_400_000) : null;
        await tx.learningCampaign.update({ where: { tenantId_id: { tenantId: campaign.tenantId, id: campaign.id } }, data: { lastRunAt: now, lastError: null, ...(nextRunAt && (!campaign.endsAt || nextRunAt <= campaign.endsAt) ? { nextRunAt } : { enabled: false }) } });
        await tx.auditLog.create({ data: { tenantId: campaign.tenantId, actorUserId: campaign.createdByUserId, action: 'learning.campaign.run', resourceType: 'learning_assignment_run', resourceId: run.id, summary: JSON.stringify({ campaignId: campaign.id, scheduledAt: scheduledAt.toISOString(), matchedCount: recipients.length }) } });
        dispatched++;
      }
      return dispatched;
    }, { maxWait: 10_000, timeout: 120_000, isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }
  async dispatchDueLearningReminders(now = new Date()) {
    return this.prisma.$transaction(async tx => {
      const lock = await tx.$queryRaw<Array<{ locked: boolean }>>`SELECT pg_try_advisory_xact_lock(781244002) AS locked`;
      if (!lock[0]?.locked) return 0;
      const through = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1));
      const reminderCandidates = await tx.learningAssignmentReminder.findMany({
        where: { status: 'PENDING', scheduledOn: { lte: through } },
        select: { assignmentId: true },
        orderBy: [{ scheduledOn: 'asc' }, { id: 'asc' }], take: 1000,
      });
      const assignmentIds = [...new Set(reminderCandidates.map(row => row.assignmentId))];
      const reminders = assignmentIds.length ? await tx.learningAssignmentReminder.findMany({
        where: { status: 'PENDING', scheduledOn: { lte: through }, assignmentId: { in: assignmentIds } },
        include: { assignment: { select: { id: true, status: true, employee: { select: { userId: true, status: true } }, tenant: { select: { businessTimeZone: true } } } } },
        orderBy: [{ scheduledOn: 'asc' }, { id: 'asc' }],
      }) : [];
      const dueByAssignment = new Map<string, typeof reminders>();
      for (const reminder of reminders) {
        const today = localDate(now, reminder.assignment.tenant.businessTimeZone);
        if (reminder.scheduledOn.toISOString().slice(0, 10) > today) continue;
        const rows = dueByAssignment.get(reminder.assignment.id) ?? [];
        rows.push(reminder);
        dueByAssignment.set(reminder.assignment.id, rows);
      }
      if (!dueByAssignment.size) return 0;
      const userCandidates = [...dueByAssignment.values()].map(rows => ({ tenantId: rows[0].tenantId, userId: rows[0].assignment.employee.userId })).filter((row): row is { tenantId: string; userId: string } => !!row.userId);
      const activeUsers = new Set((await tx.user.findMany({ where: { status: 'ACTIVE', OR: userCandidates.map(row => ({ tenantId: row.tenantId, id: row.userId })) }, select: { tenantId: true, id: true } })).map(user => `${user.tenantId}:${user.id}`));
      const sent: Array<{ tenantId: string; recipientUserId: string; businessId: string }> = [];
      for (const rows of dueByAssignment.values()) {
        const assignment = rows[0].assignment;
        const recipientUserId = assignment.employee.userId;
        const selected = assignment.status !== 'COMPLETED' && assignment.status !== 'CANCELLED' && ['ACTIVE', 'PENDING_EXIT'].includes(assignment.employee.status) && !!recipientUserId && activeUsers.has(`${rows[0].tenantId}:${recipientUserId}`)
          ? [...rows].sort((a, b) => b.scheduledOn.getTime() - a.scheduledOn.getTime() || b.id.localeCompare(a.id))[0]
          : null;
        const skippedIds = rows.filter(row => row.id !== selected?.id).map(row => row.id);
        if (skippedIds.length) await tx.learningAssignmentReminder.updateMany({ where: { id: { in: skippedIds }, status: 'PENDING' }, data: { status: 'SKIPPED' } });
        if (selected) {
          await tx.learningAssignmentReminder.update({ where: { tenantId_assignmentId_offsetDays: { tenantId: selected.tenantId, assignmentId: selected.assignmentId, offsetDays: selected.offsetDays } }, data: { status: 'SENT', sentAt: now } });
          sent.push({ tenantId: selected.tenantId, recipientUserId: recipientUserId!, businessId: assignment.id });
        } else if (rows.length === 1) {
          await tx.learningAssignmentReminder.updateMany({ where: { id: rows[0].id, status: 'PENDING' }, data: { status: 'SKIPPED' } });
        }
      }
      for (const tenantId of new Set(sent.map(row => row.tenantId))) {
        await writeLocalizedNotifications(tx, sent.filter(row => row.tenantId === tenantId).map(row => ({ tenantId, recipientUserId: row.recipientUserId, eventType: 'LEARNING_REMINDER', businessType: 'LEARNING_ASSIGNMENT', businessId: row.businessId })));
      }
      return sent.length;
    }, { maxWait: 10_000, timeout: 60_000, isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }
  async dispatchDueLearningRecertifications(now = new Date()) {
    return this.prisma.$transaction(async tx => {
      const lock = await tx.$queryRaw<Array<{ locked: boolean }>>`SELECT pg_try_advisory_xact_lock(781244003) AS locked`;
      if (!lock[0]?.locked) return 0;
      const policies = await tx.learningCourseVersion.findMany({ where: { certificateEnabled: true, renewalLeadDays: { not: null } }, select: { tenantId: true, id: true, renewalLeadDays: true, tenant: { select: { businessTimeZone: true } } } });
      const versionsByWindow = new Map<string, { tenantId: string; days: number; timeZone: string; ids: string[] }>();
      for (const policy of policies) if (policy.renewalLeadDays) {
        const key = `${policy.tenantId}:${policy.renewalLeadDays}:${policy.tenant.businessTimeZone}`;
        const group = versionsByWindow.get(key) ?? { tenantId: policy.tenantId, days: policy.renewalLeadDays, timeZone: policy.tenant.businessTimeZone, ids: [] };
        group.ids.push(policy.id);
        versionsByWindow.set(key, group);
      }
      const dueWindows = [...versionsByWindow.values()].map(group => {
        const renewalThroughDate = addCalendarDays(localDate(now, group.timeZone), group.days);
        const renewalWindowEnd = startOfDayInTimeZone(addCalendarDays(renewalThroughDate, 1), group.timeZone);
        return { tenantId: group.tenantId, courseVersionId: { in: group.ids }, expiresAt: { not: null, lt: renewalWindowEnd } };
      });
      if (!dueWindows.length) return 0;
      const credentials = await tx.learningCredential.findMany({
        where: { renewalAssignmentCreatedAt: null, revokedAt: null, OR: dueWindows },
        include: { employee: { select: { id: true, status: true, userId: true } }, courseVersion: { include: { course: { select: { createdByUserId: true } }, tenant: { select: { businessTimeZone: true } } } } },
        orderBy: [{ expiresAt: 'asc' }, { id: 'asc' }], take: 500,
      });
      let createdCount = 0;
      for (const credential of credentials) {
        const expiresAt = credential.expiresAt;
        const leadDays = credential.courseVersion.renewalLeadDays;
        const timeZone = credential.courseVersion.tenant.businessTimeZone;
        if (!expiresAt || !leadDays || localDate(expiresAt, timeZone) > addCalendarDays(localDate(now, timeZone), leadDays)) continue;
        const markHandled = () => tx.learningCredential.update({ where: { tenantId_id: { tenantId: credential.tenantId, id: credential.id } }, data: { renewalAssignmentCreatedAt: now } });
        if (!['ACTIVE', 'PENDING_EXIT'].includes(credential.employee.status)) { await markHandled(); continue; }
        const newerCredential = await tx.learningCredential.findFirst({ where: { tenantId: credential.tenantId, employeeId: credential.employeeId, courseVersionId: credential.courseVersionId, issuedAt: { gt: credential.issuedAt }, expiresAt: { gt: now } }, select: { id: true } });
        if (newerCredential) { await markHandled(); continue; }
        const activeAssignment = await tx.learningAssignment.findFirst({ where: { tenantId: credential.tenantId, employeeId: credential.employeeId, courseVersionId: credential.courseVersionId, status: { in: ['ASSIGNED', 'IN_PROGRESS'] } }, select: { id: true } });
        if (activeAssignment) { await markHandled(); continue; }
        const dueDate = new Date(`${localDate(expiresAt, timeZone)}T00:00:00.000Z`);
        const run = await tx.learningAssignmentRun.create({ data: { tenantId: credential.tenantId, courseVersionId: credential.courseVersionId, createdByUserId: credential.courseVersion.course.createdByUserId, rule: { reason: 'CERTIFICATE_RENEWAL', credentialId: credential.id }, dueDate, matchedCount: 1 } });
        await tx.learningAssignmentRecipient.create({ data: { tenantId: credential.tenantId, runId: run.id, employeeId: credential.employeeId } });
        const assignment = await tx.learningAssignment.create({ data: { tenantId: credential.tenantId, employeeId: credential.employeeId, assignedByUserId: credential.courseVersion.course.createdByUserId, courseVersionId: credential.courseVersionId, title: credential.courseVersion.title, summary: credential.courseVersion.summary, dueDate, estimatedMinutes: credential.courseVersion.estimatedMinutes, assignedAt: now }, select: { id: true } });
        await createLearningReminderPlans(tx, [{ tenantId: credential.tenantId, id: assignment.id, dueDate }]);
        const user = credential.employee.userId ? await tx.user.findFirst({ where: { tenantId: credential.tenantId, id: credential.employee.userId, status: 'ACTIVE' }, select: { id: true } }) : null;
        if (user) await writeLocalizedNotifications(tx, [{ tenantId: credential.tenantId, recipientUserId: user.id, eventType: 'LEARNING_ASSIGNED', businessType: 'LEARNING_ASSIGNMENT', businessId: assignment.id }]);
        await tx.auditLog.create({ data: { tenantId: credential.tenantId, actorUserId: credential.courseVersion.course.createdByUserId, action: 'learning.credential.renewal_assign', resourceType: 'learning_assignment', resourceId: assignment.id, summary: JSON.stringify({ credentialId: credential.id, expiresAt: expiresAt.toISOString() }) } });
        await markHandled();
        createdCount++;
      }
      return createdCount;
    }, { maxWait: 10_000, timeout: 120_000, isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }
  async listPaths(actor: ActorContext) {
    this.require(actor, 'learning.read');
    const manage = this.hasTenantScope(actor, 'learning.course_manage');
    const paths = await this.prisma.learningPath.findMany({ where: { tenantId: actor.tenantId, ...(manage ? {} : { status: 'PUBLISHED' }) }, include: { versions: { where: manage ? undefined : { publishedAt: { not: null } }, orderBy: { version: 'desc' }, take: 1 } }, orderBy: { updatedAt: 'desc' }, take: 100 });
    return paths.map(path => ({ ...path, ...(!manage && path.versions[0] ? { title: path.versions[0].title, summary: path.versions[0].summary } : {}) }));
  }
  async createPath(actor: ActorContext, input: LearningPathInput) {
    this.requireTenant(actor, 'learning.course_manage');
    await this.validatePathCourses(actor, input.courses);
    return this.prisma.$transaction(async tx => {
      const path = await tx.learningPath.create({ data: { tenantId: actor.tenantId, createdByUserId: actor.userId, title: input.title.trim(), summary: input.summary?.trim() || null } });
      await tx.learningPathVersion.create({ data: { tenantId: actor.tenantId, pathId: path.id, version: 1, title: path.title, summary: path.summary, courses: input.courses as Prisma.InputJsonValue } });
      await this.audit(actor, 'learning.path.create', 'learning_path', path.id, { version: 1 });
      return path;
    });
  }
  async updatePath(actor: ActorContext, id: string, input: LearningPathInput) {
    this.requireTenant(actor, 'learning.course_manage');
    await this.validatePathCourses(actor, input.courses);
    return this.prisma.$transaction(async tx => {
      const path = await tx.learningPath.findFirst({ where: { tenantId: actor.tenantId, id } });
      if (!path || path.status === 'ARCHIVED') throw new NotFoundException('Learning path not found');
      const current = await tx.learningPathVersion.findFirst({ where: { tenantId: actor.tenantId, pathId: id, version: path.currentVersion } });
      const version = current?.publishedAt ? path.currentVersion + 1 : path.currentVersion;
      await tx.learningPathVersion.upsert({ where: { tenantId_pathId_version: { tenantId: actor.tenantId, pathId: id, version } }, create: { tenantId: actor.tenantId, pathId: id, version, title: input.title.trim(), summary: input.summary?.trim() || null, courses: input.courses as Prisma.InputJsonValue }, update: { title: input.title.trim(), summary: input.summary?.trim() || null, courses: input.courses as Prisma.InputJsonValue } });
      const updated = await tx.learningPath.update({ where: { tenantId_id: { tenantId: actor.tenantId, id } }, data: { title: input.title.trim(), summary: input.summary?.trim() || null, currentVersion: version } });
      await this.audit(actor, 'learning.path.draft.update', 'learning_path', id, { version });
      return updated;
    });
  }
  async publishPath(actor: ActorContext, id: string) {
    this.requireTenant(actor, 'learning.course_manage');
    return this.prisma.$transaction(async tx => {
      const path = await tx.learningPath.findFirst({ where: { tenantId: actor.tenantId, id } });
      if (!path) throw new NotFoundException('Learning path not found');
      const version = await tx.learningPathVersion.findFirst({ where: { tenantId: actor.tenantId, pathId: id, version: path.currentVersion } });
      if (!version) throw new NotFoundException('Learning path draft not found');
      const publishedAt = version.publishedAt ?? new Date();
      await tx.learningPathVersion.update({ where: { tenantId_id: { tenantId: actor.tenantId, id: version.id } }, data: { publishedAt } });
      await tx.learningPath.update({ where: { tenantId_id: { tenantId: actor.tenantId, id } }, data: { status: TrainingCourseStatus.PUBLISHED } });
      await this.audit(actor, 'learning.path.publish', 'learning_path', id, { version: version.version });
      return { ...version, publishedAt };
    });
  }
  async enrollPath(actor: ActorContext, pathId: string) {
    this.require(actor, 'learning.read');
    const employeeId = actor.employeeId;
    if (!employeeId || !await this.prisma.employee.findFirst({ where: { tenantId: actor.tenantId, id: employeeId, userId: actor.userId, status: { in: ['ACTIVE', 'PENDING_EXIT'] } }, select: { id: true } })) throw new NotFoundException('Active employee binding not found');
    return this.prisma.$transaction(async tx => {
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${actor.tenantId})::int, hashtext(${`${employeeId}:${pathId}`})::int)`;
      const path = await tx.learningPath.findFirst({ where: { tenantId: actor.tenantId, id: pathId, status: 'PUBLISHED' }, include: { versions: { where: { publishedAt: { not: null } }, orderBy: { version: 'desc' }, take: 1 } } });
      const pathVersion = path?.versions[0];
      if (!pathVersion || !Array.isArray(pathVersion.courses)) throw new NotFoundException('Published learning path not found');
      const steps = pathVersion.courses.filter((item): item is Prisma.JsonObject => jsonObject(item) && item.required !== false && typeof item.courseVersionId === 'string');
      if (!steps.length) throw new BadRequestException('Learning path has no required courses');
      for (const courseVersionId of steps.map(step => String(step.courseVersionId)).sort()) await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${actor.tenantId})::int, hashtext(${`${employeeId}:${courseVersionId}`})::int)`;
      const created: Array<{ id: string; courseVersionId: string }> = [];
      const existing: string[] = [];
      for (const step of steps) {
        const courseVersionId = String(step.courseVersionId);
        const version = await tx.learningCourseVersion.findFirst({ where: { tenantId: actor.tenantId, id: courseVersionId, publishedAt: { not: null }, course: { status: 'PUBLISHED' } } });
        if (!version) throw new ConflictException('A required course in this path is no longer available');
        const active = await tx.learningAssignment.findFirst({ where: { tenantId: actor.tenantId, employeeId, courseVersionId, status: { not: 'CANCELLED' } }, select: { id: true } });
        if (active) { existing.push(courseVersionId); continue; }
        const assignment = await tx.learningAssignment.create({ data: { tenantId: actor.tenantId, employeeId, assignedByUserId: actor.userId, courseVersionId, title: version.title, summary: version.summary, estimatedMinutes: version.estimatedMinutes, progress: { pathVersionId: pathVersion.id, prerequisiteCourseVersionIds: Array.isArray(step.prerequisiteCourseVersionIds) ? step.prerequisiteCourseVersionIds : [] }, assignedAt: new Date() }, select: { id: true } });
        created.push({ id: assignment.id, courseVersionId });
      }
      if (created.length) await writeLocalizedNotifications(tx, created.map(item => ({ tenantId: actor.tenantId, recipientUserId: actor.userId, eventType: 'LEARNING_ASSIGNED', businessType: 'LEARNING_ASSIGNMENT', businessId: item.id })));
      await tx.auditLog.create({ data: { tenantId: actor.tenantId, actorUserId: actor.userId, action: 'learning.path.self_enroll', resourceType: 'learning_path', resourceId: pathId, summary: JSON.stringify({ pathVersionId: pathVersion.id, createdCount: created.length, existingCount: existing.length }) } });
      return { pathId, pathVersionId: pathVersion.id, createdCount: created.length, existingCount: existing.length };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }
  async assignPath(actor: ActorContext, pathId: string, rule: AssignmentRuleInput['rule'], dueDate?: string, offsets?: number[]) {
    this.require(actor, 'learning.assign');
    const reminderOffsets = normalizeLearningReminderOffsets(offsets);
    const path = await this.prisma.learningPath.findFirst({ where: { tenantId: actor.tenantId, id: pathId, status: 'PUBLISHED' }, include: { versions: { where: { publishedAt: { not: null } }, orderBy: { version: 'desc' }, take: 1 } } });
    const courses = path?.versions[0]?.courses;
    if (!path?.versions[0] || !Array.isArray(courses)) throw new NotFoundException('Published learning path not found');
    const steps = courses.filter((item): item is Prisma.JsonObject => !!item && typeof item === 'object' && !Array.isArray(item)).filter(item => item.required !== false && typeof item.courseVersionId === 'string');
    if (!steps.length) throw new BadRequestException('Learning path has no courses');
    const due = dueDate ? new Date(`${dueDate}T00:00:00.000Z`) : undefined;
    if (dueDate && (!/^\d{4}-\d{2}-\d{2}$/.test(dueDate) || !Number.isFinite(due?.getTime()))) throw new BadRequestException('dueDate must use YYYY-MM-DD');
    const where = await this.employeeRuleWhere(actor, rule);
    return this.prisma.$transaction(async tx => {
      const employees = await this.findRuleAudience(tx, actor.tenantId, where, rule);
      if (employees.length > 1000) throw new BadRequestException('Assignment rule matches more than 1000 employees; narrow the rule');
      const runs: Array<{ id: string; courseVersionId: string; matchedCount: number }> = [];
      for (const step of steps) {
        const courseVersionId = String(step.courseVersionId);
        const version = await tx.learningCourseVersion.findFirst({ where: { tenantId: actor.tenantId, id: courseVersionId, publishedAt: { not: null } } });
        if (!version) throw new NotFoundException('Published course version not found');
        const run = await tx.learningAssignmentRun.create({ data: { tenantId: actor.tenantId, courseVersionId, createdByUserId: actor.userId, rule: rule as Prisma.InputJsonValue, dueDate: due, matchedCount: employees.length } });
        if (employees.length) await tx.learningAssignmentRecipient.createMany({ data: employees.map(employee => ({ tenantId: actor.tenantId, runId: run.id, employeeId: employee.id })) });
        const assignments = employees.length ? await tx.learningAssignment.createManyAndReturn({ data: employees.map(employee => ({ tenantId: actor.tenantId, employeeId: employee.id, assignedByUserId: actor.userId, courseVersionId, title: version.title, summary: version.summary, dueDate: due, estimatedMinutes: version.estimatedMinutes, reminderOffsets, progress: { pathVersionId: path.versions[0].id, prerequisiteCourseVersionIds: Array.isArray(step.prerequisiteCourseVersionIds) ? step.prerequisiteCourseVersionIds : [] }, assignedAt: new Date() })), select: { id: true } }) : [];
        await createLearningReminderPlans(tx, assignments.map(assignment => ({ tenantId: actor.tenantId, id: assignment.id, dueDate: due, reminderOffsets })));
        runs.push({ id: run.id, courseVersionId: run.courseVersionId, matchedCount: run.matchedCount });
      }
      await tx.auditLog.create({ data: { tenantId: actor.tenantId, actorUserId: actor.userId, action: 'learning.path.assign', resourceType: 'learning_path', resourceId: pathId, summary: JSON.stringify({ pathVersionId: path.versions[0].id, runIds: runs.map(run => run.id), matchedCount: employees.length }) } });
      return { pathId, runs };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }
  private async validatePathCourses(actor: ActorContext, courses: LearningPathInput['courses']) {
    if (!Array.isArray(courses) || courses.some(course => !jsonObject(course) || !isUuid(course.courseVersionId) || (course.prerequisiteCourseVersionIds !== undefined && (!Array.isArray(course.prerequisiteCourseVersionIds) || course.prerequisiteCourseVersionIds.some(id => !isUuid(id)))))) throw new BadRequestException('Learning path contains an invalid course version or prerequisite');
    const ids = [...new Set(courses.map(course => course.courseVersionId))];
    if (!ids.length || ids.length !== courses.length) throw new BadRequestException('Learning path needs unique ordered course versions');
    const versions = await this.prisma.learningCourseVersion.findMany({ where: { tenantId: actor.tenantId, id: { in: ids }, publishedAt: { not: null } }, select: { id: true } });
    if (versions.length !== ids.length) throw new BadRequestException('Learning path includes an unpublished or unavailable course version');
    const known = new Set(ids);
    const order = new Map(ids.map((id, index) => [id, index]));
    if (courses.some((course, index) => {
      const prerequisites = course.prerequisiteCourseVersionIds ?? [];
      return prerequisites.length !== new Set(prerequisites).size || prerequisites.some(id => !known.has(id) || order.get(id)! >= index || courses[order.get(id)!]?.required === false);
    })) throw new BadRequestException('Learning path prerequisites must point to unique required courses earlier in the path');
  }

  async listSessions(actor: ActorContext) {
    this.require(actor, 'learning.read');
    const sessions = await this.prisma.learningSession.findMany({ where: { tenantId: actor.tenantId, ...(this.hasTenantScope(actor, 'learning.course_manage') ? {} : { status: 'SCHEDULED', course: { status: 'PUBLISHED' } }) }, select: { id: true, mode: true, status: true, startsAt: true, endsAt: true, timeZone: true, location: true, meetingUrl: true, capacity: true, courseVersion: { select: { title: true } }, course: { select: { id: true, title: true } }, enrollments: actor.employeeId ? { where: { employeeId: actor.employeeId }, select: { id: true, status: true, checkedInAt: true } } : false, _count: { select: { enrollments: { where: { status: { in: ['ENROLLED', 'ATTENDED'] } } } } } }, orderBy: { startsAt: 'asc' }, take: 200 });
    return sessions.map(session => ({ ...session, course: { ...session.course, title: session.courseVersion.title } }));
  }
  async getLearnerSession(actor: ActorContext, sessionId: string) {
    this.require(actor, 'learning.read');
    const tenantWide = this.hasTenantScope(actor, 'learning.course_manage');
    const visibilityWhere: Prisma.LearningSessionWhereInput = tenantWide ? {} : {
      OR: [
        { status: 'SCHEDULED', course: { status: 'PUBLISHED' } },
        ...(actor.employeeId ? [{ enrollments: { some: { employeeId: actor.employeeId, employee: { userId: actor.userId, status: { in: [EmployeeStatus.ACTIVE, EmployeeStatus.PENDING_EXIT] } } } } }] : []),
      ],
    };
    const session = await this.prisma.learningSession.findFirst({
      where: { tenantId: actor.tenantId, id: sessionId, ...visibilityWhere },
      select: {
        id: true, mode: true, status: true, startsAt: true, endsAt: true, timeZone: true, location: true, meetingUrl: true, capacity: true,
        courseVersion: { select: { title: true } },
        course: { select: { id: true, title: true } },
        enrollments: actor.employeeId ? { where: { employeeId: actor.employeeId }, select: { id: true, status: true, checkedInAt: true } } : false,
        _count: { select: { enrollments: { where: { status: { in: ['ENROLLED', 'ATTENDED'] } } } } },
      },
    });
    if (!session) throw new NotFoundException('Learning session not found');
    return { ...session, course: { ...session.course, title: session.courseVersion.title } };
  }
  async createSession(actor: ActorContext, input: LearningSessionInput) {
    this.requireTenant(actor, 'learning.course_manage');
    const startsAt = new Date(input.startsAt), endsAt = new Date(input.endsAt);
    if (endsAt <= startsAt) throw new BadRequestException('Session end must be after its start');
    const meetingUrl = input.meetingUrl ? secureExternalUrl(input.meetingUrl) : null;
    const version = await this.prisma.learningCourseVersion.findFirst({ where: { tenantId: actor.tenantId, course: { id: input.courseId, status: 'PUBLISHED' }, publishedAt: { not: null } }, orderBy: { version: 'desc' }, select: { id: true, courseId: true } });
    if (!version) throw new NotFoundException('Published course not found');
    const token = randomBytes(24).toString('base64url');
    const session = await this.prisma.learningSession.create({ data: { tenantId: actor.tenantId, courseId: version.courseId, courseVersionId: version.id, createdByUserId: actor.userId, mode: input.mode, startsAt, endsAt, timeZone: input.timeZone, location: input.location?.trim() || null, meetingUrl, capacity: input.capacity ?? null, checkInTokenHash: hash(token), checkInExpiresAt: new Date(endsAt.getTime() + 30 * 60_000) } });
    await this.audit(actor, 'learning.session.create', 'learning_session', session.id, { mode: session.mode });
    return { ...session, checkInToken: token };
  }
  async updateSession(actor: ActorContext, sessionId: string, input: LearningSessionUpdateInput) {
    this.requireTenant(actor, 'learning.course_manage');
    if (!Object.keys(input).length) throw new BadRequestException('Provide at least one session field to update');
    return this.prisma.$transaction(async tx => {
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${actor.tenantId})::int, hashtext(${sessionId})::int)`;
      const current = await tx.learningSession.findFirst({ where: { tenantId: actor.tenantId, id: sessionId, status: 'SCHEDULED', startsAt: { gt: new Date() } } });
      if (!current) throw new NotFoundException('Future scheduled session not found');
      const startsAt = input.startsAt ? new Date(input.startsAt) : current.startsAt;
      const endsAt = input.endsAt ? new Date(input.endsAt) : current.endsAt;
      if (endsAt <= startsAt || startsAt <= new Date()) throw new BadRequestException('Session must start in the future and end after its start');
      const confirmed = await tx.learningEnrollment.count({ where: { tenantId: actor.tenantId, sessionId, status: { in: ['ENROLLED', 'ATTENDED'] } } });
      if (input.capacity !== undefined && input.capacity !== null && input.capacity < confirmed) throw new BadRequestException('Capacity cannot be lower than the number of confirmed learners');
      const meetingUrl = input.meetingUrl === undefined ? current.meetingUrl : input.meetingUrl ? secureExternalUrl(input.meetingUrl) : null;
      const token = randomBytes(24).toString('base64url');
      const updated = await tx.learningSession.update({ where: { tenantId_id: { tenantId: actor.tenantId, id: sessionId } }, data: {
        ...(input.mode !== undefined ? { mode: input.mode } : {}), startsAt, endsAt,
        ...(input.timeZone !== undefined ? { timeZone: input.timeZone } : {}),
        ...(input.location !== undefined ? { location: input.location.trim() || null } : {}), meetingUrl,
        ...(input.capacity !== undefined ? { capacity: input.capacity } : {}),
        checkInTokenHash: hash(token), checkInExpiresAt: new Date(endsAt.getTime() + 30 * 60_000),
      } });
      const enrolled = await tx.learningEnrollment.findMany({ where: { tenantId: actor.tenantId, sessionId, status: { in: ['ENROLLED', 'WAITLISTED'] } }, include: { employee: { select: { userId: true } } }, take: 5000 });
      await writeLocalizedNotifications(tx, enrolled.flatMap(item => item.employee.userId ? [{ tenantId: actor.tenantId, recipientUserId: item.employee.userId, eventType: 'LEARNING_SESSION_UPDATED', businessType: 'LEARNING_SESSION', businessId: sessionId }] : []));
      const capacityIncreased = input.capacity !== undefined && (input.capacity === null || (current.capacity !== null && input.capacity > current.capacity));
      let promoted: typeof enrolled = [];
      if (capacityIncreased) {
        const waitlisted = enrolled.filter(item => item.status === 'WAITLISTED');
        const openSlots = updated.capacity === null ? waitlisted.length : Math.max(0, updated.capacity - confirmed);
        promoted = waitlisted.slice(0, openSlots);
        if (promoted.length) {
          await tx.learningEnrollment.updateMany({ where: { tenantId: actor.tenantId, id: { in: promoted.map(item => item.id) }, status: 'WAITLISTED' }, data: { status: 'ENROLLED' } });
          const waitingEvents = await tx.learningEnrollmentEvent.findMany({ where: { tenantId: actor.tenantId, enrollmentId: { in: promoted.map(item => item.id) }, eventType: 'WAITLISTED', resolutions: { none: { eventType: { in: ['PROMOTED', 'WITHDRAWN'] } } } }, select: { id: true, enrollmentId: true }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }] });
          const pendingWaitlistByEnrollment = new Map<string, string>();
          for (const event of waitingEvents) if (!pendingWaitlistByEnrollment.has(event.enrollmentId)) pendingWaitlistByEnrollment.set(event.enrollmentId, event.id);
          await tx.learningEnrollmentEvent.createMany({ data: promoted.flatMap(item => { const waitlistEventId = pendingWaitlistByEnrollment.get(item.id); return waitlistEventId ? [{ tenantId: actor.tenantId, sessionId, enrollmentId: item.id, employeeId: item.employeeId, actorUserId: actor.userId, eventType: 'PROMOTED', waitlistEventId }] : []; }) });
          await writeLocalizedNotifications(tx, promoted.flatMap(item => item.employee.userId ? [{ tenantId: actor.tenantId, recipientUserId: item.employee.userId, eventType: 'LEARNING_SESSION_PROMOTED', businessType: 'LEARNING_SESSION', businessId: sessionId }] : []));
        }
      }
      await tx.auditLog.create({ data: { tenantId: actor.tenantId, actorUserId: actor.userId, action: 'learning.session.update', resourceType: 'learning_session', resourceId: sessionId, summary: JSON.stringify({ startsAt, endsAt, enrollmentCount: enrolled.length }) } });
      return { ...updated, checkInToken: token, promotedCount: promoted.length };
    });
  }
  async cancelSession(actor: ActorContext, sessionId: string) {
    this.requireTenant(actor, 'learning.course_manage');
    return this.prisma.$transaction(async tx => {
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${actor.tenantId})::int, hashtext(${sessionId})::int)`;
      const session = await tx.learningSession.findFirst({ where: { tenantId: actor.tenantId, id: sessionId, status: 'SCHEDULED', startsAt: { gt: new Date() } } });
      if (!session) throw new NotFoundException('Future scheduled session not found');
      const enrolled = await tx.learningEnrollment.findMany({ where: { tenantId: actor.tenantId, sessionId, status: { in: ['ENROLLED', 'WAITLISTED'] } }, include: { employee: { select: { userId: true } } }, take: 5000 });
      await tx.learningEnrollment.updateMany({ where: { tenantId: actor.tenantId, sessionId, status: { in: ['ENROLLED', 'WAITLISTED'] } }, data: { status: 'CANCELLED' } });
      const cancelled = await tx.learningSession.update({ where: { tenantId_id: { tenantId: actor.tenantId, id: sessionId } }, data: { status: 'CANCELLED', checkInTokenHash: null, checkInExpiresAt: null } });
      await writeLocalizedNotifications(tx, enrolled.flatMap(item => item.employee.userId ? [{ tenantId: actor.tenantId, recipientUserId: item.employee.userId, eventType: 'LEARNING_SESSION_CANCELLED', businessType: 'LEARNING_SESSION', businessId: sessionId }] : []));
      await tx.auditLog.create({ data: { tenantId: actor.tenantId, actorUserId: actor.userId, action: 'learning.session.cancel', resourceType: 'learning_session', resourceId: sessionId, summary: JSON.stringify({ enrollmentCount: enrolled.length }) } });
      return cancelled;
    });
  }
  async enroll(actor: ActorContext, sessionId: string) {
    this.require(actor, 'learning.read');
    if (!actor.employeeId) throw new NotFoundException('Employee binding not found');
    const employeeId = actor.employeeId;
    if (!await this.prisma.employee.findFirst({ where: { tenantId: actor.tenantId, id: employeeId, userId: actor.userId, status: { in: ['ACTIVE', 'PENDING_EXIT'] } }, select: { id: true } })) throw new NotFoundException('Active employee binding not found');
    return this.prisma.$transaction(async tx => {
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${actor.tenantId})::int, hashtext(${sessionId})::int)`;
      const session = await tx.learningSession.findFirst({ where: { tenantId: actor.tenantId, id: sessionId, status: 'SCHEDULED', startsAt: { gt: new Date() }, course: { status: 'PUBLISHED' } } });
      if (!session) throw new NotFoundException('Open session not found');
      const existing = await tx.learningEnrollment.findUnique({ where: { tenantId_sessionId_employeeId: { tenantId: actor.tenantId, sessionId, employeeId } } });
      if (existing && existing.status !== 'CANCELLED') return existing;
      const count = await tx.learningEnrollment.count({ where: { tenantId: actor.tenantId, sessionId, status: { in: ['ENROLLED', 'ATTENDED'] } } });
      const status = session.capacity !== null && count >= session.capacity ? 'WAITLISTED' : 'ENROLLED';
      const enrollment = existing
        ? await tx.learningEnrollment.update({ where: { tenantId_id: { tenantId: actor.tenantId, id: existing.id } }, data: { status, createdAt: new Date(), checkedInAt: null } })
        : await tx.learningEnrollment.create({ data: { tenantId: actor.tenantId, sessionId, employeeId, status } });
      if (status === 'WAITLISTED') await tx.learningEnrollmentEvent.create({ data: { tenantId: actor.tenantId, sessionId, enrollmentId: enrollment.id, employeeId, actorUserId: actor.userId, eventType: 'WAITLISTED' } });
      return enrollment;
    });
  }
  async withdraw(actor: ActorContext, sessionId: string) {
    this.require(actor, 'learning.read');
    const employeeId = actor.employeeId;
    if (!employeeId || !await this.prisma.employee.findFirst({ where: { tenantId: actor.tenantId, id: employeeId, userId: actor.userId, status: { in: ['ACTIVE', 'PENDING_EXIT'] } }, select: { id: true } })) throw new NotFoundException('Active employee binding not found');
    return this.prisma.$transaction(async tx => {
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${actor.tenantId})::int, hashtext(${sessionId})::int)`;
      const session = await tx.learningSession.findFirst({ where: { tenantId: actor.tenantId, id: sessionId, status: 'SCHEDULED', startsAt: { gt: new Date() } }, select: { id: true, capacity: true } });
      if (!session) throw new NotFoundException('Open session not found');
      const enrollment = await tx.learningEnrollment.findUnique({ where: { tenantId_sessionId_employeeId: { tenantId: actor.tenantId, sessionId, employeeId } } });
      if (!enrollment || enrollment.status === 'CANCELLED') return { status: 'CANCELLED', promoted: false };
      if (!['ENROLLED', 'WAITLISTED'].includes(enrollment.status)) throw new ConflictException('This enrollment can no longer be withdrawn');
      await tx.learningEnrollment.update({ where: { tenantId_id: { tenantId: actor.tenantId, id: enrollment.id } }, data: { status: 'CANCELLED' } });
      if (enrollment.status === 'WAITLISTED') {
        const waitlistEvent = await tx.learningEnrollmentEvent.findFirst({ where: { tenantId: actor.tenantId, enrollmentId: enrollment.id, eventType: 'WAITLISTED', resolutions: { none: { eventType: { in: ['PROMOTED', 'WITHDRAWN'] } } } }, select: { id: true }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }] });
        if (waitlistEvent) await tx.learningEnrollmentEvent.create({ data: { tenantId: actor.tenantId, sessionId, enrollmentId: enrollment.id, employeeId, actorUserId: actor.userId, eventType: 'WITHDRAWN', waitlistEventId: waitlistEvent.id } });
      }
      let promoted = false;
      if (enrollment.status === 'ENROLLED') {
        const occupied = await tx.learningEnrollment.count({ where: { tenantId: actor.tenantId, sessionId, status: { in: ['ENROLLED', 'ATTENDED'] } } });
        if (session.capacity === null || occupied < session.capacity) {
          const next = await tx.learningEnrollment.findFirst({ where: { tenantId: actor.tenantId, sessionId, status: 'WAITLISTED' }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }], include: { employee: { select: { userId: true } } } });
          if (next) {
            await tx.learningEnrollment.update({ where: { tenantId_id: { tenantId: actor.tenantId, id: next.id } }, data: { status: 'ENROLLED' } });
            const waitlistEvent = await tx.learningEnrollmentEvent.findFirst({ where: { tenantId: actor.tenantId, enrollmentId: next.id, eventType: 'WAITLISTED', resolutions: { none: { eventType: { in: ['PROMOTED', 'WITHDRAWN'] } } } }, select: { id: true }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }] });
            if (waitlistEvent) await tx.learningEnrollmentEvent.create({ data: { tenantId: actor.tenantId, sessionId, enrollmentId: next.id, employeeId: next.employeeId, actorUserId: actor.userId, eventType: 'PROMOTED', waitlistEventId: waitlistEvent.id } });
            const user = next.employee.userId ? await tx.user.findFirst({ where: { tenantId: actor.tenantId, id: next.employee.userId, status: 'ACTIVE' }, select: { id: true } }) : null;
            if (user) await writeLocalizedNotifications(tx, [{ tenantId: actor.tenantId, recipientUserId: user.id, eventType: 'LEARNING_SESSION_PROMOTED', businessType: 'LEARNING_SESSION', businessId: sessionId }]);
            promoted = true;
          }
        }
      }
      await tx.auditLog.create({ data: { tenantId: actor.tenantId, actorUserId: actor.userId, action: 'learning.session.withdraw', resourceType: 'learning_session', resourceId: sessionId, summary: JSON.stringify({ enrollmentId: enrollment.id, promoted }) } });
      return { status: 'CANCELLED', promoted };
    });
  }
  async checkIn(actor: ActorContext, sessionId: string, token: string) {
    this.require(actor, 'learning.read');
    if (!actor.employeeId) throw new NotFoundException('Employee binding not found');
    const employeeId = actor.employeeId;
    if (!await this.prisma.employee.findFirst({ where: { tenantId: actor.tenantId, id: employeeId, userId: actor.userId, status: { in: ['ACTIVE', 'PENDING_EXIT'] } }, select: { id: true } })) throw new NotFoundException('Active employee binding not found');
    return this.prisma.$transaction(async tx => {
      const session = await tx.learningSession.findFirst({ where: { tenantId: actor.tenantId, id: sessionId }, include: { courseVersion: { select: { title: true } } } });
      const now = new Date();
      if (!session || !session.checkInTokenHash || session.checkInTokenHash !== hash(token) || !session.checkInExpiresAt || session.checkInExpiresAt < now || now < session.startsAt || now > new Date(session.endsAt.getTime() + 30 * 60_000)) throw new ConflictException('Check-in code is invalid or expired');
      const enrollment = await tx.learningEnrollment.findFirst({ where: { tenantId: actor.tenantId, sessionId, employeeId, status: 'ENROLLED' } });
      if (!enrollment) throw new ConflictException('Enroll in this session before checking in');
      await tx.learningEnrollment.update({ where: { tenantId_id: { tenantId: actor.tenantId, id: enrollment.id } }, data: { status: 'ATTENDED', checkedInAt: now } });
      await tx.learningAttendanceEvent.create({ data: { tenantId: actor.tenantId, enrollmentId: enrollment.id, employeeId, actorUserId: actor.userId, method: 'CODE' } });
      await recordXapiStatement(tx, { tenantId: actor.tenantId, employeeId, verb: 'attended', verbDisplay: 'attended', objectId: session.id, objectName: session.courseVersion.title, objectType: 'meeting', occurredAt: now, courseVersionId: session.courseVersionId, result: { completion: true } });
      return { checkedInAt: now.toISOString() };
    });
  }
  async markAttendance(actor: ActorContext, enrollmentId: string, status: 'ATTENDED' | 'ABSENT') {
    this.require(actor, 'training.attendance_manage');
    const scope = await this.scopes.where(actor, 'training.attendance_manage');
    const enrollment = await this.prisma.learningEnrollment.findFirst({ where: { tenantId: actor.tenantId, id: enrollmentId, employee: scope } });
    if (!enrollment) throw new NotFoundException('Enrollment not found');
    return this.prisma.$transaction(async tx => {
      const updated = await tx.learningEnrollment.update({ where: { tenantId_id: { tenantId: actor.tenantId, id: enrollmentId } }, data: { status, checkedInAt: status === 'ATTENDED' ? new Date() : null } });
      const event = await tx.learningAttendanceEvent.create({ data: { tenantId: actor.tenantId, enrollmentId, employeeId: enrollment.employeeId, actorUserId: actor.userId, method: 'MANUAL' } });
      if (status === 'ATTENDED') {
        const session = await tx.learningSession.findFirstOrThrow({ where: { tenantId: actor.tenantId, id: enrollment.sessionId }, include: { courseVersion: { select: { title: true } } } });
        await recordXapiStatement(tx, { tenantId: actor.tenantId, employeeId: enrollment.employeeId, verb: 'attended', verbDisplay: 'attended', objectId: session.id, objectName: session.courseVersion.title, objectType: 'meeting', occurredAt: event.recordedAt, courseVersionId: session.courseVersionId, result: { completion: true } });
      }
      return updated;
    });
  }
  async listSessionEnrollments(actor: ActorContext, sessionId: string) {
    this.require(actor, 'training.attendance_manage');
    const scope = await this.scopes.where(actor, 'training.attendance_manage');
    const session = await this.prisma.learningSession.findFirst({ where: { tenantId: actor.tenantId, id: sessionId }, select: { id: true } });
    if (!session) throw new NotFoundException('Learning session not found');
    const where = { tenantId: actor.tenantId, sessionId, employee: scope };
    const [enrollments, statusCounts] = await Promise.all([
      this.prisma.learningEnrollment.findMany({ where, select: { id: true, status: true, checkedInAt: true, employee: { select: { id: true, employeeNo: true, fullName: true } } }, orderBy: { createdAt: 'asc' }, take: 501 }),
      this.prisma.learningEnrollment.groupBy({ by: ['status'], where, _count: { _all: true } }),
    ]);
    return { enrollments: enrollments.slice(0, 500), limited: enrollments.length > 500, statusCounts: Object.fromEntries(statusCounts.map(row => [row.status, row._count._all])) };
  }

  async createAssessment(actor: ActorContext, input: AssessmentInput) {
    this.requireTenant(actor, 'learning.assessment_manage');
    let questions = input.questions ?? [];
    if (input.bankItemIds?.length) {
      const bankItems = await this.prisma.learningQuestionBankItem.findMany({ where: { tenantId: actor.tenantId, id: { in: input.bankItemIds }, active: true } });
      if (bankItems.length !== new Set(input.bankItemIds).size) throw new BadRequestException('Question bank item is unavailable');
      questions = [...questions, ...bankItems.map(item => ({ ...(jsonObject(item.question) ? item.question : {}), id: item.id, type: item.type }))];
    }
    if (!questions.length) throw new BadRequestException('Assessment needs at least one question');
    this.validateQuestions(questions, 'assessment');
    const assessment = await this.prisma.learningAssessment.create({ data: { tenantId: actor.tenantId, title: input.title.trim(), passPercent: input.passPercent, questions: questions as Prisma.InputJsonValue, published: true } });
    await this.audit(actor, 'learning.assessment.publish', 'learning_assessment', assessment.id, { questionCount: questions.length });
    return assessment;
  }
  async listAssessments(actor: ActorContext) {
    this.requireTenant(actor, 'learning.assessment_manage');
    return this.prisma.learningAssessment.findMany({ where: { tenantId: actor.tenantId, published: true }, select: { id: true, title: true, passPercent: true, version: true, createdAt: true }, orderBy: { createdAt: 'desc' }, take: 200 });
  }
  async listQuestionBank(actor: ActorContext) {
    this.requireTenant(actor, 'learning.assessment_manage');
    return this.prisma.learningQuestionBankItem.findMany({ where: { tenantId: actor.tenantId, active: true }, orderBy: [{ type: 'asc' }, { createdAt: 'desc' }], take: 500 });
  }
  async createQuestionBankItem(actor: ActorContext, input: QuestionBankItemInput) {
    this.requireTenant(actor, 'learning.assessment_manage');
    const question = { ...input.question, id: randomBytes(16).toString('hex'), type: input.type };
    this.validateQuestions([question], 'assessment');
    return this.prisma.learningQuestionBankItem.create({ data: { tenantId: actor.tenantId, type: input.type, category: input.category?.trim() || null, question: question as Prisma.InputJsonValue } });
  }
  private validateQuestions(questions: Array<Record<string, unknown>>, kind: 'assessment' | 'survey') {
    for (const question of questions) {
      if (typeof question.id !== 'string' || typeof question.prompt !== 'string' || !question.prompt.trim()) throw new BadRequestException('Each item needs an id and prompt');
      const allowed = kind === 'survey' ? ['choice', 'multi_choice', 'scale', 'text'] : ['single_choice', 'multiple_choice', 'true_false', 'fill_blank', 'written'];
      if (typeof question.type !== 'string' || !allowed.includes(question.type)) throw new BadRequestException('Unsupported question type');
      if (['choice', 'multi_choice', 'single_choice', 'multiple_choice'].includes(question.type) && (!Array.isArray(question.options) || question.options.length < 2)) throw new BadRequestException('Choice items need at least two options');
    }
  }
  async getAssessment(actor: ActorContext, id: string) {
    this.require(actor, 'learning.read');
    const assessment = await this.prisma.learningAssessment.findFirst({ where: { tenantId: actor.tenantId, id, published: true } });
    if (!assessment) throw new NotFoundException('Assessment not found');
    const questions = Array.isArray(assessment.questions) ? assessment.questions.filter((item): item is Prisma.JsonObject => !!item && typeof item === 'object' && !Array.isArray(item)).map(item => { const { correctAnswer: _answer, ...publicItem } = item; return publicItem; }) : [];
    return { id: assessment.id, title: assessment.title, version: assessment.version, passPercent: assessment.passPercent, questions };
  }
  async submitAssessment(actor: ActorContext, id: string, input: AssessmentAttemptInput) {
    this.require(actor, 'learning.read');
    if (!actor.employeeId) throw new NotFoundException('Employee binding not found');
    const employeeId = actor.employeeId;
    return this.prisma.$transaction(async tx => {
      const assessment = await tx.learningAssessment.findFirst({ where: { tenantId: actor.tenantId, id, published: true } });
      if (!assessment) throw new NotFoundException('Assessment not found');
      let assignmentId: string | null = null;
      let courseVersionId: string | null = null;
      if (input.assignmentId) {
        const assignment = await tx.learningAssignment.findFirst({ where: { tenantId: actor.tenantId, id: input.assignmentId, employeeId, status: { in: ['ASSIGNED', 'IN_PROGRESS'] } }, select: { id: true, courseVersionId: true, courseVersion: { select: { activities: true } } } });
        const activities = Array.isArray(assignment?.courseVersion?.activities) ? assignment.courseVersion.activities.filter((item): item is Prisma.JsonObject => !!item && typeof item === 'object' && !Array.isArray(item)) : [];
        if (!assignment || !activities.some(activity => activity.assessmentId === assessment.id)) throw new BadRequestException('Assessment is not part of this active learning assignment');
        assignmentId = assignment.id;
        courseVersionId = assignment.courseVersionId;
      }
      const questions = Array.isArray(assessment.questions) ? assessment.questions.filter((item): item is Prisma.JsonObject => !!item && typeof item === 'object' && !Array.isArray(item)) : [];
      let correct = 0, objective = 0;
      for (const q of questions) {
        if (q.type === 'written') continue;
        objective++;
        const expected = q.correctAnswer, actual = input.answers[String(q.id)];
        if (Array.isArray(expected) && Array.isArray(actual) ? expected.length === actual.length && expected.every(value => actual.includes(value)) : expected === actual) correct++;
      }
      const needsReview = questions.some(q => q.type === 'written');
      const scorePercent = objective ? Math.round(correct * 100 / objective) : null;
      const passed = needsReview || scorePercent === null ? null : scorePercent >= assessment.passPercent;
      const attempt = await tx.learningAssessmentAttempt.create({ data: { tenantId: actor.tenantId, assessmentId: assessment.id, employeeId, assignmentId, answers: input.answers as Prisma.InputJsonValue, scorePercent, passed } });
      await recordXapiStatement(tx, { tenantId: actor.tenantId, employeeId, verb: 'attempted', verbDisplay: 'attempted', objectId: assessment.id, objectName: assessment.title, objectType: 'assessment', occurredAt: attempt.submittedAt, assignmentId, courseVersionId, result: { completion: true, ...(scorePercent === null ? {} : { score: { raw: scorePercent, min: 0, max: 100, scaled: scorePercent / 100 } }), ...(passed === null ? {} : { success: passed }) } });
      return attempt;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }
  async listAssessmentAttempts(actor: ActorContext, assessmentId: string) {
    this.requireTenant(actor, 'learning.assessment_manage');
    return this.prisma.learningAssessmentAttempt.findMany({ where: { tenantId: actor.tenantId, assessmentId }, include: { employee: { select: { employeeNo: true, fullName: true } } }, orderBy: { submittedAt: 'desc' }, take: 500 });
  }
  async assessmentReviewQueue(actor: ActorContext) {
    this.requireTenant(actor, 'learning.assessment_manage');
    const where = { tenantId: actor.tenantId, passed: null };
    const [attempts, total] = await Promise.all([
      this.prisma.learningAssessmentAttempt.findMany({ where, include: { employee: { select: { employeeNo: true, fullName: true } }, assessment: { select: { title: true, passPercent: true, questions: true } }, assignment: { select: { title: true, courseVersion: { select: { title: true } } } } }, orderBy: [{ submittedAt: 'asc' }, { id: 'asc' }], take: 501 }),
      this.prisma.learningAssessmentAttempt.count({ where }),
    ]);
    const items = attempts.slice(0, 500).map(attempt => ({
      id: attempt.id,
      answers: attempt.answers,
      scorePercent: attempt.scorePercent,
      submittedAt: attempt.submittedAt,
      employee: attempt.employee,
      assignment: attempt.assignment,
      assessment: { title: attempt.assessment.title, passPercent: attempt.assessment.passPercent },
      questions: Array.isArray(attempt.assessment.questions) ? attempt.assessment.questions.filter((item): item is Prisma.JsonObject => jsonObject(item)).map(({ correctAnswer: _answer, ...question }) => question) : [],
    }));
    return { items, total, limited: attempts.length > 500 };
  }
  async reviewAssessmentAttempt(actor: ActorContext, attemptId: string, input: AssessmentReviewInput) {
    this.requireTenant(actor, 'learning.assessment_manage');
    const attempt = await this.prisma.learningAssessmentAttempt.findFirst({ where: { tenantId: actor.tenantId, id: attemptId } });
    if (!attempt) throw new NotFoundException('Assessment attempt not found');
    const reviewed = await this.prisma.learningAssessmentAttempt.update({ where: { id: attemptId }, data: { scorePercent: input.scorePercent, passed: input.passed, reviewedAt: new Date() } });
    await this.audit(actor, 'learning.assessment.attempt.review', 'learning_assessment_attempt', attemptId, { scorePercent: input.scorePercent, passed: input.passed });
    return reviewed;
  }

  async createSurvey(actor: ActorContext, input: SurveyInput) {
    this.requireTenant(actor, 'learning.survey_manage');
    this.validateQuestions(input.questions, 'survey');
    const survey = await this.prisma.learningSurvey.create({ data: { tenantId: actor.tenantId, title: input.title.trim(), questions: input.questions as Prisma.InputJsonValue, anonymous: input.anonymous, published: true } });
    await this.audit(actor, 'learning.survey.publish', 'learning_survey', survey.id, { anonymous: survey.anonymous });
    return survey;
  }
  async listSurveys(actor: ActorContext) {
    this.requireTenant(actor, 'learning.survey_manage');
    return this.prisma.learningSurvey.findMany({ where: { tenantId: actor.tenantId, published: true }, select: { id: true, title: true, anonymous: true, createdAt: true }, orderBy: { createdAt: 'desc' }, take: 200 });
  }
  async getSurvey(actor: ActorContext, id: string) {
    this.require(actor, 'learning.read');
    const survey = await this.prisma.learningSurvey.findFirst({ where: { tenantId: actor.tenantId, id, published: true }, select: { id: true, title: true, questions: true, anonymous: true } });
    if (!survey) throw new NotFoundException('Survey not found');
    return survey;
  }
  async submitSurvey(actor: ActorContext, id: string, input: SurveyResponseInput) {
    this.require(actor, 'learning.read');
    if (!actor.employeeId) throw new NotFoundException('Employee binding not found');
    const employeeId = actor.employeeId;
    const survey = await this.prisma.learningSurvey.findFirst({ where: { tenantId: actor.tenantId, id, published: true }, select: { id: true, title: true, anonymous: true } });
    if (!survey) throw new NotFoundException('Survey not found');
    let assignmentId: string | null = null;
    let courseVersionId: string | null = null;
    if (input.assignmentId) {
      if (survey.anonymous) throw new BadRequestException('Anonymous survey responses cannot be linked to a learner assignment');
      const assignment = await this.prisma.learningAssignment.findFirst({ where: { tenantId: actor.tenantId, id: input.assignmentId, employeeId, status: { in: ['ASSIGNED', 'IN_PROGRESS'] } }, select: { id: true, courseVersionId: true, courseVersion: { select: { activities: true } } } });
      const activities = Array.isArray(assignment?.courseVersion?.activities) ? assignment.courseVersion.activities.filter((item): item is Prisma.JsonObject => !!item && typeof item === 'object' && !Array.isArray(item)) : [];
      if (!assignment || !activities.some(activity => activity.surveyId === survey.id)) throw new BadRequestException('Survey is not part of this active learning assignment');
      assignmentId = assignment.id;
      courseVersionId = assignment.courseVersionId;
    }
    const data = { tenantId: actor.tenantId, surveyId: id, employeeId: survey.anonymous ? null : employeeId, assignmentId, answers: input.answers as Prisma.InputJsonValue };
    return this.prisma.$transaction(async tx => {
      const response = assignmentId
        ? await tx.learningSurveyResponse.upsert({ where: { tenantId_surveyId_assignmentId: { tenantId: actor.tenantId, surveyId: id, assignmentId } }, create: data, update: { answers: data.answers, submittedAt: new Date() } })
        : await tx.learningSurveyResponse.create({ data });
      if (!survey.anonymous) await recordXapiStatement(tx, { tenantId: actor.tenantId, employeeId, verb: 'completed', verbDisplay: 'completed', objectId: survey.id, objectName: survey.title, objectType: 'survey', occurredAt: response.submittedAt, assignmentId, courseVersionId, result: { completion: true } });
      return response;
    });
  }
  async surveyResults(actor: ActorContext, id: string) {
    this.requireTenant(actor, 'learning.analytics.read');
    const survey = await this.prisma.learningSurvey.findFirst({ where: { tenantId: actor.tenantId, id } });
    if (!survey) throw new NotFoundException('Survey not found');
    const responses = await this.prisma.learningSurveyResponse.findMany({ where: { tenantId: actor.tenantId, surveyId: id }, select: { answers: true, submittedAt: true } });
    if (responses.length < 5) return { anonymous: survey.anonymous, suppressed: true, responseCount: null, distributions: [] };
    const questions = Array.isArray(survey.questions) ? survey.questions.filter((item): item is Prisma.JsonObject => !!item && typeof item === 'object' && !Array.isArray(item)) : [];
    const distributions = questions.map(question => {
      const counts = new Map<string, number>();
      let textResponseCount = 0;
      for (const response of responses) if (jsonObject(response.answers)) {
        const answer = response.answers[String(question.id)];
        if (['text', 'written', 'fill_blank'].includes(String(question.type))) {
          if (typeof answer === 'string' && answer.trim()) textResponseCount++;
          continue;
        }
        for (const value of Array.isArray(answer) ? answer : answer === undefined ? [] : [answer]) { const key = String(value); counts.set(key, (counts.get(key) ?? 0) + 1); }
      }
      const countsForQuestion = [...counts].filter(([, count]) => count >= 5).map(([value, count]) => ({ value, count }));
      return { questionId: question.id, prompt: question.prompt, counts: countsForQuestion, ...( ['text', 'written', 'fill_blank'].includes(String(question.type)) ? { textResponseCount: textResponseCount >= 5 ? textResponseCount : null } : {}) };
    });
    return { anonymous: survey.anonymous, suppressed: false, responseCount: responses.length, distributions };
  }

  async addTrainerNote(actor: ActorContext, input: TrainerNoteInput) {
    this.require(actor, 'learning.trainer_notes.write');
    const scope = await this.scopes.where(actor, 'learning.trainer_notes.write');
    const employee = await this.prisma.employee.findFirst({ where: { AND: [scope, { tenantId: actor.tenantId, id: input.employeeId }] }, select: { id: true } });
    if (!employee) throw new NotFoundException('Employee not found');
    return this.prisma.learningTrainerNote.create({ data: { tenantId: actor.tenantId, employeeId: employee.id, authorUserId: actor.userId, sessionId: input.sessionId ?? null, note: input.note.trim() } });
  }
  async listTrainerNotes(actor: ActorContext, employeeId: string) {
    this.require(actor, 'learning.trainer_notes.read');
    const scope = await this.scopes.where(actor, 'learning.trainer_notes.read');
    return this.prisma.learningTrainerNote.findMany({ where: { tenantId: actor.tenantId, employeeId, employee: scope }, orderBy: { createdAt: 'desc' }, take: 100 });
  }
  /** Learning assignment totals per organization and per position in one pass; ordered by the earliest follow-up. */
  private assignmentSegments(tenantId: string, today: Date, dueWindowEnd: Date): Promise<AssignmentSegment[]> {
    const open = Prisma.sql`status IN ('ASSIGNED', 'IN_PROGRESS')`;
    const start = Prisma.sql`${today.toISOString().slice(0, 10)}::date`, end = Prisma.sql`${dueWindowEnd.toISOString().slice(0, 10)}::date`;
    return this.prisma.$queryRaw<AssignmentSegment[]>`
      WITH learner AS (
        SELECT "employeeId", COUNT(*) FILTER (WHERE status <> 'CANCELLED') AS assigned, COUNT(*) FILTER (WHERE status IN ('IN_PROGRESS', 'COMPLETED')) AS started,
          COUNT(*) FILTER (WHERE status = 'COMPLETED') AS completed, COUNT(*) FILTER (WHERE ${open} AND "dueDate" < ${start}) AS overdue,
          COUNT(*) FILTER (WHERE ${open} AND "dueDate" >= ${start} AND "dueDate" < ${end}) AS due_soon, MIN("assignedAt") FILTER (WHERE ${open} AND "dueDate" < ${end}) AS first_follow_up
        FROM "LearningAssignment" WHERE "tenantId" = ${tenantId}::uuid GROUP BY "employeeId"
      ), segment AS (
        SELECT e."orgUnitId", e."positionId", COUNT(*)::int AS employees, SUM(l.assigned)::int AS assigned, SUM(l.started)::int AS started, SUM(l.completed)::int AS completed,
          (COUNT(*) FILTER (WHERE l.overdue > 0))::int AS "overdueEmployees", SUM(l.overdue)::int AS "overdueAssignments",
          (COUNT(*) FILTER (WHERE l.due_soon > 0))::int AS "dueSoonEmployees", SUM(l.due_soon)::int AS "dueSoonAssignments", MIN(l.first_follow_up) AS first_follow_up
        FROM learner l JOIN "Employee" e ON e."tenantId" = ${tenantId}::uuid AND e.id = l."employeeId"
        GROUP BY GROUPING SETS ((e."orgUnitId"), (e."positionId"))
      )
      SELECT CASE WHEN o.id IS NULL THEN 'position' ELSE 'orgUnit' END AS dimension, COALESCE(o.name, p.title) AS name, s.employees, s.assigned, s.started, s.completed,
        s."overdueEmployees", s."overdueAssignments", s."dueSoonEmployees", s."dueSoonAssignments"
      FROM segment s LEFT JOIN "OrgUnit" o ON o.id = s."orgUnitId" LEFT JOIN "Position" p ON p.id = s."positionId"
      ORDER BY s.first_follow_up, COALESCE(o.id, p.id)`;
  }
  private assignmentTrend(tenantId: string, from: Date, to: Date): Promise<AssignmentTrend[]> {
    return this.prisma.$queryRaw<AssignmentTrend[]>`
      SELECT to_char(month, 'YYYY-MM') AS month, total, assigned, started, completed FROM (
        SELECT date_trunc('month', "assignedAt") AS month, COUNT(*)::int AS total,
          (COUNT(*) FILTER (WHERE status <> 'CANCELLED'))::int AS assigned,
          (COUNT(*) FILTER (WHERE status IN ('IN_PROGRESS', 'COMPLETED')))::int AS started,
          (COUNT(*) FILTER (WHERE status = 'COMPLETED'))::int AS completed
        FROM "LearningAssignment"
        WHERE "tenantId" = ${tenantId}::uuid AND "assignedAt" >= ${from.toISOString()}::timestamp AND "assignedAt" <= ${to.toISOString()}::timestamp
        GROUP BY 1) monthly`;
  }
  async analytics(actor: ActorContext, query: LearningAnalyticsQuery = {}) {
    this.requireTenant(actor, 'learning.analytics.read');
    if (query.from && !validDateOnly(query.from) || query.to && !validDateOnly(query.to) || query.from && query.to && query.from > query.to) throw new BadRequestException('Analytics date range must use valid ordered YYYY-MM-DD dates');
    const now = new Date();
    const tenant = await this.prisma.tenant.findFirstOrThrow({ where: { id: actor.tenantId }, select: { businessTimeZone: true } });
    const assignmentDateFilter = dateRangeInTimeZone(query.from, query.to, tenant.businessTimeZone);
    const sessionDateFilter = assignmentDateFilter;
    const employeeFilter = { ...(query.orgUnitId ? { orgUnitId: query.orgUnitId } : {}), ...(query.positionId ? { positionId: query.positionId } : {}) };
    const hasEmployeeFilter = Object.keys(employeeFilter).length > 0;
    const assignmentCohortFilter = { ...(assignmentDateFilter ? { assignedAt: assignmentDateFilter } : {}), ...(hasEmployeeFilter ? { employee: employeeFilter } : {}) };
    const today = new Date(`${localDate(now, tenant.businessTimeZone)}T00:00:00.000Z`);
    const dueWindowEnd = new Date(today.getTime() + 7 * 86_400_000);
    const trendStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 11, 1));
    const [assignments, sessions, attempts, surveys, segments, trendRows, overdueAssignments, dueSoonAssignments] = await Promise.all([
      this.prisma.learningAssignment.groupBy({ by: ['status'], where: { tenantId: actor.tenantId }, _count: { _all: true } }),
      this.prisma.learningSession.groupBy({ by: ['status'], where: { tenantId: actor.tenantId }, _count: { _all: true } }),
      this.prisma.learningAssessmentAttempt.aggregate({ where: { tenantId: actor.tenantId, scorePercent: { not: null } }, _avg: { scorePercent: true }, _count: { _all: true } }),
      this.prisma.learningSurvey.findMany({ where: { tenantId: actor.tenantId }, select: { id: true, title: true, anonymous: true, _count: { select: { responses: true } } }, take: 100 }),
      this.assignmentSegments(actor.tenantId, today, dueWindowEnd),
      this.assignmentTrend(actor.tenantId, trendStart, now),
      this.prisma.learningAssignment.count({ where: { tenantId: actor.tenantId, status: { in: ['ASSIGNED', 'IN_PROGRESS'] }, dueDate: { lt: today } } }),
      this.prisma.learningAssignment.count({ where: { tenantId: actor.tenantId, status: { in: ['ASSIGNED', 'IN_PROGRESS'] }, dueDate: { gte: today, lt: dueWindowEnd } } }),
    ]);
    const segmentDataLimited = assignments.reduce((sum, row) => sum + row._count._all, 0) > 50_000;
    const orgSegments = segments.filter(segment => segment.dimension === 'orgUnit'), positionSegments = segments.filter(segment => segment.dimension === 'position');
    const compareSegments = (segments: AssignmentSegment[]): { items: SegmentComparison[]; suppressedGroupCount: number } => {
      const rows = segmentDataLimited ? [] : segments;
      return { items: rows.filter(item => item.employees >= 5).map(item => ({ name: item.name, employeeCount: item.employees, assigned: item.assigned, started: item.started, completed: item.completed, startRatePercent: item.assigned ? Math.round(item.started / item.assigned * 100) : null, completionRatePercent: item.assigned ? Math.round(item.completed / item.assigned * 100) : null })).sort((a, b) => b.assigned - a.assigned || a.name.localeCompare(b.name)), suppressedGroupCount: rows.filter(item => item.employees < 5).length };
    };
    const orgUnitComparison = compareSegments(orgSegments);
    const positionComparison = compareSegments(positionSegments);
    const orgFollowUpRows = segmentDataLimited ? [] : orgSegments.filter(group => group.overdueAssignments > 0 || group.dueSoonAssignments > 0);
    const orgFollowUp = { limited: segmentDataLimited, items: orgFollowUpRows.filter(group => group.overdueEmployees >= 5 || group.dueSoonEmployees >= 5).map(group => ({ name: group.name, overdueEmployeeCount: group.overdueEmployees >= 5 ? group.overdueEmployees : null, overdueAssignmentCount: group.overdueEmployees >= 5 ? group.overdueAssignments : null, dueSoonEmployeeCount: group.dueSoonEmployees >= 5 ? group.dueSoonEmployees : null, dueSoonAssignmentCount: group.dueSoonEmployees >= 5 ? group.dueSoonAssignments : null })), suppressedGroups: orgFollowUpRows.filter(group => group.overdueEmployees > 0 && group.overdueEmployees < 5 || group.dueSoonEmployees > 0 && group.dueSoonEmployees < 5).length };
    const trendDataLimited = trendRows.reduce((sum, row) => sum + row.total, 0) > 50_000;
    const trendByMonth = new Map(trendDataLimited ? [] : trendRows.map(({ month, assigned, started, completed }) => [month, { assigned, started, completed }] as const));
    const monthlyTrend = Array.from({ length: 12 }, (_, index) => {
      const date = new Date(Date.UTC(trendStart.getUTCFullYear(), trendStart.getUTCMonth() + index, 1));
      const month = date.toISOString().slice(0, 7);
      const point = trendByMonth.get(month) ?? { assigned: 0, started: 0, completed: 0 };
      return { month, ...point, startedRatePercent: point.assigned ? Math.round(point.started / point.assigned * 100) : null, completionRatePercent: point.assigned ? Math.round(point.completed / point.assigned * 100) : null };
    });
    const [versions, assignmentsByVersion, sessionsByVersion, courseVersionOptions, orgUnitOptions, positionOptions] = await Promise.all([
      this.prisma.learningCourseVersion.findMany({ where: { tenantId: actor.tenantId, publishedAt: { not: null }, ...(query.courseVersionId ? { id: query.courseVersionId } : {}) }, include: { course: { select: { id: true, title: true } }, competencyOutcomes: { include: { competency: { select: { id: true, name: true } } } } }, orderBy: [{ title: 'asc' }, { version: 'desc' }], take: 200 }),
      this.prisma.learningAssignment.groupBy({ by: ['courseVersionId', 'status'], where: { tenantId: actor.tenantId, courseVersionId: { not: null }, ...assignmentCohortFilter }, _count: { _all: true } }),
      this.prisma.learningSession.groupBy({ by: ['courseVersionId', 'status'], where: { tenantId: actor.tenantId, ...(sessionDateFilter ? { startsAt: sessionDateFilter } : {}), ...(hasEmployeeFilter ? { enrollments: { some: { employee: employeeFilter } } } : {}) }, _count: { _all: true } }),
      this.prisma.learningCourseVersion.findMany({ where: { tenantId: actor.tenantId, publishedAt: { not: null } }, select: { id: true, title: true, version: true }, orderBy: [{ title: 'asc' }, { version: 'desc' }], take: 201 }),
      this.prisma.orgUnit.findMany({ where: { tenantId: actor.tenantId }, select: { id: true, name: true }, orderBy: { name: 'asc' }, take: 501 }),
      this.prisma.position.findMany({ where: { tenantId: actor.tenantId }, select: { id: true, title: true, orgUnit: { select: { name: true } } }, orderBy: [{ title: 'asc' }, { id: 'asc' }], take: 501 }),
    ]);
    const filterOptionsLimited = { courseVersions: courseVersionOptions.length > 200, orgUnits: orgUnitOptions.length > 500, positions: positionOptions.length > 500 };
    const [courseFeedback, courseAttendanceRows] = await Promise.all([
      versions.length ? this.prisma.learningCourseFeedback.findMany({ where: { tenantId: actor.tenantId, courseVersionId: { in: versions.map(version => version.id) }, ...(Object.keys(assignmentCohortFilter).length ? { assignment: { is: assignmentCohortFilter } } : {}) }, select: { courseVersionId: true, employeeId: true, rating: true, submittedAt: true, id: true }, orderBy: [{ submittedAt: 'desc' }, { id: 'desc' }], take: 50_001 }) : [],
      versions.length ? this.prisma.learningEnrollment.findMany({ where: { tenantId: actor.tenantId, status: { in: ['ENROLLED', 'WAITLISTED', 'ATTENDED', 'ABSENT', 'CANCELLED'] }, session: { courseVersionId: { in: versions.map(version => version.id) }, status: 'COMPLETED', ...(sessionDateFilter ? { startsAt: sessionDateFilter } : {}) }, ...(hasEmployeeFilter ? { employee: employeeFilter } : {}) }, select: { status: true, employeeId: true, session: { select: { courseVersionId: true } } }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }], take: 50_001 }) : [],
    ]);
    const courseFeedbackLimited = courseFeedback.length > 50_000;
    const feedbackByVersion = new Map<string, Map<string, number>>();
    if (!courseFeedbackLimited) for (const feedback of courseFeedback) {
      const respondents = feedbackByVersion.get(feedback.courseVersionId) ?? new Map<string, number>();
      if (!respondents.has(feedback.employeeId)) respondents.set(feedback.employeeId, feedback.rating);
      feedbackByVersion.set(feedback.courseVersionId, respondents);
    }
    const courseAttendanceLimited = courseAttendanceRows.length > 50_000;
    const attendanceByVersion = new Map<string, { participants: Set<string>; eligible: number; attended: number; absent: number; waitlisted: number; cancelled: number }>();
    if (!courseAttendanceLimited) for (const enrollment of courseAttendanceRows) {
      const versionId = enrollment.session.courseVersionId;
      const attendance = attendanceByVersion.get(versionId) ?? { participants: new Set<string>(), eligible: 0, attended: 0, absent: 0, waitlisted: 0, cancelled: 0 };
      if (['ENROLLED', 'ATTENDED', 'ABSENT'].includes(enrollment.status)) {
        attendance.participants.add(enrollment.employeeId);
        attendance.eligible++;
      }
      if (enrollment.status === 'ATTENDED') attendance.attended++;
      if (enrollment.status === 'ABSENT') attendance.absent++;
      if (enrollment.status === 'WAITLISTED') attendance.waitlisted++;
      if (enrollment.status === 'CANCELLED') attendance.cancelled++;
      attendanceByVersion.set(versionId, attendance);
    }
    const assessmentIds = [...new Set(versions.flatMap(version => Array.isArray(version.activities) ? version.activities.filter((item): item is Prisma.JsonObject => jsonObject(item)).map(activity => activity.assessmentId).filter((id): id is string => typeof id === 'string') : []))];
    const surveyIds = [...new Set(versions.flatMap(version => Array.isArray(version.activities) ? version.activities.filter((item): item is Prisma.JsonObject => jsonObject(item)).map(activity => activity.surveyId).filter((id): id is string => typeof id === 'string') : []))];
    const [courseAssessmentAttempts, linkedSurveys, courseSurveyResponses, courseWaitlistEvents] = await Promise.all([
      assessmentIds.length ? this.prisma.learningAssessmentAttempt.findMany({ where: { tenantId: actor.tenantId, assessmentId: { in: assessmentIds }, assignmentId: { not: null }, ...(Object.keys(assignmentCohortFilter).length ? { assignment: { is: assignmentCohortFilter } } : {}) }, select: { assessmentId: true, assignmentId: true, scorePercent: true, passed: true, assignment: { select: { courseVersionId: true } } }, orderBy: [{ submittedAt: 'asc' }, { id: 'asc' }], take: 50_001 }) : [],
      surveyIds.length ? this.prisma.learningSurvey.findMany({ where: { tenantId: actor.tenantId, id: { in: surveyIds } }, select: { id: true, title: true, anonymous: true, questions: true } }) : [],
      surveyIds.length ? this.prisma.learningSurveyResponse.findMany({ where: { tenantId: actor.tenantId, surveyId: { in: surveyIds }, assignmentId: { not: null }, ...(Object.keys(assignmentCohortFilter).length ? { assignment: { is: assignmentCohortFilter } } : {}) }, select: { surveyId: true, employeeId: true, answers: true, submittedAt: true, assignment: { select: { courseVersionId: true } } }, orderBy: [{ submittedAt: 'desc' }, { id: 'desc' }], take: 50_001 }) : [],
      versions.length ? this.prisma.learningEnrollmentEvent.findMany({ where: { tenantId: actor.tenantId, eventType: { in: ['WAITLISTED', 'PROMOTED'] }, session: { courseVersionId: { in: versions.map(version => version.id) }, status: 'COMPLETED', ...(sessionDateFilter ? { startsAt: sessionDateFilter } : {}) }, ...(hasEmployeeFilter ? { employee: employeeFilter } : {}) }, select: { id: true, employeeId: true, eventType: true, waitlistEventId: true, session: { select: { courseVersionId: true } } }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }], take: 50_001 }) : [],
    ]);
    const courseAssessmentDataLimited = courseAssessmentAttempts.length > 50_000;
    const courseSurveyDataLimited = courseSurveyResponses.length > 50_000;
    const courseWaitlistDataLimited = courseWaitlistEvents.length > 50_000;
    const courseAssessmentStats = new Map<string, { attemptCount: number; scoreSum: number; scoreCount: number; passedAttemptCount: number }>();
    if (!courseAssessmentDataLimited) for (const attempt of courseAssessmentAttempts) {
      const versionId = attempt.assignment?.courseVersionId;
      if (!versionId) continue;
      const key = `${versionId}:${attempt.assessmentId}`;
      const stat = courseAssessmentStats.get(key) ?? { attemptCount: 0, scoreSum: 0, scoreCount: 0, passedAttemptCount: 0 };
      stat.attemptCount++;
      if (attempt.scorePercent !== null) { stat.scoreSum += attempt.scorePercent; stat.scoreCount++; }
      if (attempt.passed === true) stat.passedAttemptCount++;
      courseAssessmentStats.set(key, stat);
    }
    const courseSurveyRespondents = new Map<string, Map<string, typeof courseSurveyResponses[number]>>();
    if (!courseSurveyDataLimited) for (const response of courseSurveyResponses) {
      const versionId = response.assignment?.courseVersionId;
      if (versionId && response.employeeId) {
        const key = `${versionId}:${response.surveyId}`;
        const respondents = courseSurveyRespondents.get(key) ?? new Map<string, typeof response>();
        if (!respondents.has(response.employeeId)) respondents.set(response.employeeId, response);
        courseSurveyRespondents.set(key, respondents);
      }
    }
    const waitlistByVersion = new Map<string, { entries: Map<string, string>; promotedEntries: Set<string>; participants: Set<string> }>();
    if (!courseWaitlistDataLimited) for (const event of courseWaitlistEvents) {
      const versionId = event.session.courseVersionId;
      const stat = waitlistByVersion.get(versionId) ?? { entries: new Map<string, string>(), promotedEntries: new Set<string>(), participants: new Set<string>() };
      if (event.eventType === 'WAITLISTED') { stat.entries.set(event.id, event.employeeId); stat.participants.add(event.employeeId); }
      if (event.eventType === 'PROMOTED' && event.waitlistEventId) stat.promotedEntries.add(event.waitlistEventId);
      waitlistByVersion.set(versionId, stat);
    }
    const mappedVersions = versions.filter(version => version.competencyOutcomes.length > 0);
    const mappedVersionIds = mappedVersions.map(version => version.id);
    const completedAssignments = mappedVersionIds.length ? await this.prisma.learningAssignment.findMany({ where: { tenantId: actor.tenantId, courseVersionId: { in: mappedVersionIds }, status: 'COMPLETED', completedAt: { not: null }, ...assignmentCohortFilter }, select: { employeeId: true, courseVersionId: true, assignedAt: true, completedAt: true }, orderBy: [{ completedAt: 'desc' }, { id: 'asc' }], take: 10_001 }) : [];
    const competencyEvidenceTruncated = completedAssignments.length > 10_000;
    const latestCompletionByEmployeeVersion = new Map<string, typeof completedAssignments[number]>();
    for (const assignment of completedAssignments.slice(0, 10_000)) if (assignment.completedAt) {
      const key = `${assignment.courseVersionId}:${assignment.employeeId}`;
      if (!latestCompletionByEmployeeVersion.has(key)) latestCompletionByEmployeeVersion.set(key, assignment);
    }
    const latestCompletions = [...latestCompletionByEmployeeVersion.values()];
    const mappedCompetencyIds = [...new Set(mappedVersions.flatMap(version => version.competencyOutcomes.map(outcome => outcome.competencyId)))];
    const assessmentWindowStart = latestCompletions.length ? new Date(Math.min(...latestCompletions.map(item => (item.assignedAt ?? item.completedAt!).getTime() - 180 * 86_400_000))) : null;
    const assessmentWindowEnd = latestCompletions.length ? new Date(Math.max(...latestCompletions.map(item => item.completedAt!.getTime() + 180 * 86_400_000))) : null;
    const competencyAssessments = !competencyEvidenceTruncated && latestCompletions.length && mappedCompetencyIds.length && assessmentWindowStart && assessmentWindowEnd
      ? await this.prisma.competencyAssessment.findMany({ where: { tenantId: actor.tenantId, employeeId: { in: [...new Set(latestCompletions.map(item => item.employeeId))] }, competencyId: { in: mappedCompetencyIds }, assessedAt: { gte: assessmentWindowStart, lte: assessmentWindowEnd } }, select: { employeeId: true, competencyId: true, level: true, assessedAt: true, validUntil: true }, orderBy: [{ assessedAt: 'asc' }, { id: 'asc' }], take: 50_001 })
      : [];
    const competencyAssessmentTruncated = competencyAssessments.length > 50_000;
    const evidenceByEmployeeCompetency = new Map<string, typeof competencyAssessments>();
    if (!competencyAssessmentTruncated) for (const assessment of competencyAssessments) {
      const key = `${assessment.employeeId}:${assessment.competencyId}`;
      const evidence = evidenceByEmployeeCompetency.get(key) ?? [];
      evidence.push(assessment);
      evidenceByEmployeeCompetency.set(key, evidence);
    }
    const effectPairs = new Map<string, Array<{ before: number; after: number }>>();
    if (!competencyEvidenceTruncated && !competencyAssessmentTruncated) for (const assignment of latestCompletions) {
      if (!assignment.courseVersionId || !assignment.completedAt) continue;
      const version = mappedVersions.find(item => item.id === assignment.courseVersionId);
      if (!version) continue;
      const assignedAt = assignment.assignedAt ?? assignment.completedAt;
      const baselineStart = new Date(assignedAt.getTime() - 180 * 86_400_000);
      const followUpEnd = new Date(assignment.completedAt.getTime() + 180 * 86_400_000);
      for (const outcome of version.competencyOutcomes) {
        const evidence = evidenceByEmployeeCompetency.get(`${assignment.employeeId}:${outcome.competencyId}`) ?? [];
        const valid = evidence.filter(item => item.validUntil === null || item.validUntil > item.assessedAt);
        const baseline = valid.filter(item => item.assessedAt >= baselineStart && item.assessedAt <= assignedAt).at(-1);
        const followUp = valid.find(item => item.assessedAt > assignment.completedAt! && item.assessedAt <= followUpEnd);
        if (baseline && followUp) {
          const key = `${assignment.courseVersionId}:${outcome.competencyId}`;
          const pairs = effectPairs.get(key) ?? [];
          pairs.push({ before: baseline.level, after: followUp.level });
          effectPairs.set(key, pairs);
        }
      }
    }
    const surveyById = new Map(linkedSurveys.map(row => [row.id, row] as const));
    const statusMap = (rows: Array<{ courseVersionId: string | null; status: string; _count: { _all: number } }>, versionId: string) => Object.fromEntries(rows.filter(row => row.courseVersionId === versionId).map(row => [row.status, row._count._all]));
    const courseOutcomes = versions.map(version => {
      const activityRows = Array.isArray(version.activities) ? version.activities.filter((item): item is Prisma.JsonObject => jsonObject(item)) : [];
      const assignmentStatus = statusMap(assignmentsByVersion, version.id);
      const sessionStatus = statusMap(sessionsByVersion, version.id);
      const courseAssessmentIds = [...new Set(activityRows.map(activity => activity.assessmentId).filter((id): id is string => typeof id === 'string'))];
      const courseAssessments = courseAssessmentIds.map(id => courseAssessmentStats.get(`${version.id}:${id}`)).filter((row): row is NonNullable<typeof row> => !!row);
      const attemptCount = courseAssessmentDataLimited ? null : courseAssessments.reduce((sum, row) => sum + row.attemptCount, 0);
      const scoreCount = courseAssessments.reduce((sum, row) => sum + row.scoreCount, 0);
      const scoreSum = courseAssessments.reduce((sum, row) => sum + row.scoreSum, 0);
      const averageScorePercent = courseAssessmentDataLimited || !scoreCount ? null : scoreSum / scoreCount;
      const passedAttemptCount = courseAssessmentDataLimited ? null : courseAssessments.reduce((sum, row) => sum + row.passedAttemptCount, 0);
      const courseSurveyIds = [...new Set(activityRows.map(activity => activity.surveyId).filter((id): id is string => typeof id === 'string'))];
      const courseSurveys = courseSurveyIds.map(id => surveyById.get(id)).filter((row): row is typeof linkedSurveys[number] => !!row).map(row => {
        const respondents = courseSurveyRespondents.get(`${version.id}:${row.id}`);
        const responseCount = respondents?.size ?? 0;
        const suppressed = row.anonymous || responseCount < 5;
        const questions = Array.isArray(row.questions) ? row.questions.filter((item): item is Prisma.JsonObject => jsonObject(item)) : [];
        const distributions = suppressed || courseSurveyDataLimited ? [] : questions.map(question => {
          const counts = new Map<string, number>();
          let textResponseCount = 0;
          for (const response of respondents?.values() ?? []) if (jsonObject(response.answers)) {
            const answer = response.answers[String(question.id)];
            if (['text', 'written', 'fill_blank'].includes(String(question.type))) {
              if (typeof answer === 'string' && answer.trim()) textResponseCount++;
              continue;
            }
            for (const value of Array.isArray(answer) ? answer : answer === undefined ? [] : [answer]) { const valueKey = String(value); counts.set(valueKey, (counts.get(valueKey) ?? 0) + 1); }
          }
          return { questionId: question.id, prompt: question.prompt, counts: [...counts].filter(([, count]) => count >= 5).map(([value, count]) => ({ value, count })), ...(['text', 'written', 'fill_blank'].includes(String(question.type)) ? { textResponseCount: textResponseCount >= 5 ? textResponseCount : null } : {}) };
        });
        return { id: row.id, title: row.title, anonymous: row.anonymous, suppressed, limited: !row.anonymous && courseSurveyDataLimited, responseCount: suppressed || courseSurveyDataLimited ? null : responseCount, distributions };
      });
      const waitlistStats = waitlistByVersion.get(version.id);
      const waitlistEntryCount = waitlistStats?.entries.size ?? 0;
      const promotedWaitlistCount = waitlistStats ? [...waitlistStats.entries.keys()].filter(id => waitlistStats.promotedEntries.has(id)).length : 0;
      const waitlistParticipantCount = waitlistStats?.participants.size ?? 0;
      const waitlistSuppressed = waitlistEntryCount > 0 && waitlistParticipantCount < 5;
      const waitlistConversion = { limited: courseWaitlistDataLimited, suppressed: waitlistSuppressed, trackedSince: '2026-12-01', waitlistParticipantCount: courseWaitlistDataLimited || waitlistSuppressed ? null : waitlistParticipantCount, waitlistEntryCount: courseWaitlistDataLimited || waitlistSuppressed ? null : waitlistEntryCount, promotedCount: courseWaitlistDataLimited || waitlistSuppressed ? null : promotedWaitlistCount, conversionRatePercent: courseWaitlistDataLimited || waitlistSuppressed || waitlistEntryCount === 0 ? null : Math.round(promotedWaitlistCount / waitlistEntryCount * 100) };
      const competencyEffects = version.competencyOutcomes.map(outcome => {
        const pairs = effectPairs.get(`${version.id}:${outcome.competencyId}`) ?? [];
        const suppressed = competencyEvidenceTruncated || competencyAssessmentTruncated || pairs.length < 5;
        const beforeAverage = pairs.length ? pairs.reduce((sum, pair) => sum + pair.before, 0) / pairs.length : null;
        const afterAverage = pairs.length ? pairs.reduce((sum, pair) => sum + pair.after, 0) / pairs.length : null;
        return { competencyId: outcome.competencyId, name: outcome.competency.name, required: outcome.required, targetLevel: outcome.targetLevel, suppressed, limited: competencyEvidenceTruncated || competencyAssessmentTruncated, pairedCount: suppressed ? null : pairs.length, baselineAverageLevel: suppressed || beforeAverage === null ? null : Math.round(beforeAverage * 100) / 100, followUpAverageLevel: suppressed || afterAverage === null ? null : Math.round(afterAverage * 100) / 100, averageChange: suppressed || beforeAverage === null || afterAverage === null ? null : Math.round((afterAverage - beforeAverage) * 100) / 100 };
      });
      const feedbackRatings = feedbackByVersion.get(version.id);
      const feedbackSuppressed = courseFeedbackLimited || (feedbackRatings?.size ?? 0) < 5;
      const feedbackAverage = feedbackRatings?.size ? [...feedbackRatings.values()].reduce((sum, rating) => sum + rating, 0) / feedbackRatings.size : null;
      const attendance = attendanceByVersion.get(version.id);
      const attendanceSuppressed = courseAttendanceLimited || (attendance?.participants.size ?? 0) < 5;
      const assigned = (assignmentStatus.ASSIGNED ?? 0) + (assignmentStatus.IN_PROGRESS ?? 0) + (assignmentStatus.COMPLETED ?? 0);
      const started = (assignmentStatus.IN_PROGRESS ?? 0) + (assignmentStatus.COMPLETED ?? 0);
      const completed = assignmentStatus.COMPLETED ?? 0;
      return { courseId: version.course.id, courseVersionId: version.id, title: version.title, version: version.version, assignments: assignmentStatus, assigned, started, startedRatePercent: assigned ? Math.round(started / assigned * 100) : null, completed, completionRatePercent: assigned ? Math.round(completed / assigned * 100) : null, sessions: sessionStatus, attendance: { limited: courseAttendanceLimited, suppressed: attendanceSuppressed, participantCount: attendanceSuppressed ? null : attendance?.participants.size ?? 0, enrolledCount: attendanceSuppressed ? null : attendance?.eligible ?? 0, attendedCount: attendanceSuppressed ? null : attendance?.attended ?? 0, absentCount: attendanceSuppressed ? null : attendance?.absent ?? 0, waitlistedCount: attendanceSuppressed ? null : attendance?.waitlisted ?? 0, cancelledEnrollmentCount: attendanceSuppressed ? null : attendance?.cancelled ?? 0, attendanceRatePercent: attendanceSuppressed || !attendance?.eligible ? null : Math.round(attendance.attended / attendance.eligible * 100) }, waitlistConversion, assessments: { attemptCount, passedAttemptCount, averageScorePercent, limited: courseAssessmentDataLimited }, feedback: { limited: courseFeedbackLimited, suppressed: feedbackSuppressed, responseCount: feedbackSuppressed ? null : feedbackRatings?.size ?? 0, averageRating: feedbackSuppressed || feedbackAverage === null ? null : Math.round(feedbackAverage * 100) / 100 }, surveys: courseSurveys, competencyEffects };
    });
    return { filters: { from: query.from ?? null, to: query.to ?? null, courseVersionId: query.courseVersionId ?? null, orgUnitId: query.orgUnitId ?? null, positionId: query.positionId ?? null, cohortDateBasis: 'assignment.assignedAt', sessionDateBasis: 'session.startsAt' }, filterOptionsLimited, courseVersionOptions: courseVersionOptions.slice(0, 200), orgUnitOptions: orgUnitOptions.slice(0, 500), positionOptions: positionOptions.slice(0, 500), followUp: { overdueAssignments, dueSoonAssignments, businessDate: localDate(now, tenant.businessTimeZone) }, orgFollowUp, assignments: assignments.map(row => ({ status: row.status, count: row._count._all })), sessions: sessions.map(row => ({ status: row.status, count: row._count._all })), assessments: { attemptCount: attempts._count._all, averageScorePercent: attempts._avg.scorePercent }, surveys: surveys.map(row => ({ id: row.id, title: row.title, anonymous: row.anonymous, suppressed: row.anonymous && row._count.responses < 5, responseCount: row.anonymous && row._count.responses < 5 ? null : row._count.responses })), segmentComparison: { limited: segmentDataLimited, orgUnits: orgUnitComparison.items, positions: positionComparison.items, suppressedOrgUnitCount: orgUnitComparison.suppressedGroupCount, suppressedPositionCount: positionComparison.suppressedGroupCount }, monthlyTrend: { limited: trendDataLimited, points: trendDataLimited ? [] : monthlyTrend }, competencyEvidenceLimited: competencyEvidenceTruncated || competencyAssessmentTruncated, courseOutcomes };
  }
  async exportLearningRecordsCsv(actor: ActorContext, from?: string, to?: string) {
    this.requireTenant(actor, 'learning.analytics.read');
    if (from && !validDateOnly(from) || to && !validDateOnly(to) || from && to && from > to) throw new BadRequestException('Export date range must use valid ordered YYYY-MM-DD dates');
    const tenant = await this.prisma.tenant.findFirstOrThrow({ where: { id: actor.tenantId }, select: { businessTimeZone: true } });
    const assignedAtRange = dateRangeInTimeZone(from, to, tenant.businessTimeZone);
    const where: Prisma.LearningAssignmentWhereInput = { tenantId: actor.tenantId, ...(assignedAtRange ? { assignedAt: assignedAtRange } : {}) };
    const rowCount = await this.prisma.learningAssignment.count({ where, take: 10_001 });
    const assignments = rowCount > 10_000 ? [] : await this.prisma.learningAssignment.findMany({
      where,
      include: { employee: { select: { employeeNo: true, fullName: true } }, courseVersion: { select: { id: true, courseId: true, title: true, version: true } } },
      orderBy: [{ assignedAt: 'asc' }, { id: 'asc' }], take: 10_000,
    });
    await this.prisma.auditLog.create({ data: { tenantId: actor.tenantId, actorUserId: actor.userId, action: 'learning.records.export', resourceType: 'learning_export', resourceId: actor.userId, summary: JSON.stringify({ from: from ?? null, to: to ?? null, rowCount, truncatedAtLimit: rowCount > 10_000 }) } });
    if (rowCount > 10_000) throw new BadRequestException('Export exceeds 10,000 rows; narrow the date range');
    const columns = ['record_id', 'employee_no', 'employee_name', 'course_id', 'course_version_id', 'course_title', 'course_version', 'status', 'assigned_at', 'due_date', 'completed_at', 'progress_json'];
    const rows = assignments.map(item => [item.id, item.employee.employeeNo, item.employee.fullName, item.courseVersion?.courseId ?? '', item.courseVersion?.id ?? '', item.courseVersion?.title ?? item.title, item.courseVersion?.version ?? '', item.status, item.assignedAt?.toISOString() ?? '', item.dueDate?.toISOString().slice(0, 10) ?? '', item.completedAt?.toISOString() ?? '', JSON.stringify(item.progress)]);
    return `\uFEFF${[columns, ...rows].map(row => row.map(csvCell).join(',')).join('\r\n')}\r\n`;
  }
  async exportXapiStatements(actor: ActorContext, from?: string, to?: string) {
    this.requireTenant(actor, 'learning.analytics.read');
    if (from && !validDateOnly(from) || to && !validDateOnly(to) || from && to && from > to) throw new BadRequestException('Export date range must use valid ordered YYYY-MM-DD dates');
    const tenant = await this.prisma.tenant.findFirstOrThrow({ where: { id: actor.tenantId }, select: { businessTimeZone: true } });
    const occurredAtRange = dateRangeInTimeZone(from, to, tenant.businessTimeZone);
    const rows = await this.prisma.learningXapiStatement.findMany({
      where: { tenantId: actor.tenantId, ...(occurredAtRange ? { occurredAt: occurredAtRange } : {}) },
      select: { id: true, statement: true }, orderBy: [{ occurredAt: 'asc' }, { id: 'asc' }], take: 10_001,
    });
    await this.prisma.auditLog.create({ data: { tenantId: actor.tenantId, actorUserId: actor.userId, action: 'learning.xapi.export', resourceType: 'learning_export', resourceId: actor.userId, summary: JSON.stringify({ from: from ?? null, to: to ?? null, rowCount: rows.length, truncatedAtLimit: rows.length > 10_000 }) } });
    if (rows.length > 10_000) throw new BadRequestException('Export exceeds 10,000 statements; narrow the date range');
    return JSON.stringify(rows.map(row => row.statement));
  }
}
