import { Transform } from 'class-transformer';
import { ArrayMaxSize, ArrayUnique, IsArray, IsBoolean, IsIn, IsInt, IsISO8601, IsObject, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min, MinLength } from 'class-validator';

export class CoursewareCategoryInput {
  @IsString() @MaxLength(100) name!: string;
  @IsString() @MaxLength(60) code!: string;
}

export class CoursewareInput {
  @IsString() @MaxLength(200) title!: string;
  @IsOptional() @IsString() @MaxLength(2000) description?: string;
  @IsOptional() @IsUUID('4') categoryId?: string;
  @IsIn(['pdf', 'image', 'office', 'audio', 'video_link', 'file', 'scorm12']) mediaKind!: string;
  @IsOptional() @IsString() @MaxLength(2000) externalUrl?: string;
  @IsOptional() @Transform(({ value }) => typeof value === 'string' ? value.split(',').map((tag: string) => tag.trim()).filter(Boolean) : value) @IsArray() @ArrayMaxSize(30) @IsString({ each: true }) tags?: string[];
  @IsOptional() @IsIn(['PRIVATE', 'ORGANIZATION', 'PUBLIC']) visibility?: 'PRIVATE' | 'ORGANIZATION' | 'PUBLIC';
}

export class ScormRuntimeInput {
  @IsObject() cmi!: Record<string, unknown>;
}

export class LearningCourseInput {
  @IsString() @MaxLength(200) title!: string;
  @IsOptional() @IsString() @MaxLength(2000) summary?: string;
  @IsOptional() @IsString() @MaxLength(100) category?: string;
  @IsOptional() @IsInt() @Min(0) @Max(100000) estimatedMinutes?: number;
  @IsOptional() @IsBoolean() certificateEnabled?: boolean;
  @IsOptional() @IsInt() @Min(1) @Max(36500) certificateValidityDays?: number;
  @IsOptional() @IsInt() @Min(1) @Max(365) renewalLeadDays?: number;
  @IsOptional() @IsArray() @ArrayMaxSize(100) @IsObject({ each: true }) competencyOutcomes?: Array<{ competencyId: string; targetLevel: number; required?: boolean }>;
  @IsArray() @ArrayMaxSize(200) @IsObject({ each: true }) activities!: Array<Record<string, unknown>>;
}

export class AssignmentRuleInput {
  @IsUUID('4') courseVersionId!: string;
  @IsOptional() @IsString() dueDate?: string;
  @IsOptional() @IsArray() @ArrayMaxSize(12) @ArrayUnique() @IsInt({ each: true }) @Min(-365, { each: true }) @Max(365, { each: true }) reminderOffsets?: number[];
  @IsObject() rule!: { matchMode?: 'ALL' | 'ANY'; employeeIds?: string[]; excludedEmployeeIds?: string[]; orgUnitIds?: string[]; excludedOrgUnitIds?: string[]; includeDescendants?: boolean; excludeOrgUnitDescendants?: boolean; positionIds?: string[]; excludedPositionIds?: string[]; virtualOrgIds?: string[]; excludedVirtualOrgIds?: string[]; supervisorUserIds?: string[]; excludedSupervisorUserIds?: string[]; competencyGaps?: Array<{ competencyId: string; belowLevel: number }>; competencyGapMode?: 'ANY' | 'ALL'; positionProfileGapMode?: 'ANY' | 'ALL'; learningHistory?: Array<{ courseVersionId: string; status: 'NOT_ASSIGNED' | 'NOT_COMPLETED' | 'IN_PROGRESS' | 'COMPLETED' }>; learningHistoryMode?: 'ANY' | 'ALL'; statuses?: Array<'PRE_ONBOARDING' | 'ACTIVE' | 'PENDING_EXIT'>; hiredFrom?: string; hiredTo?: string };
}

export class LearningPathAssignmentInput {
  @IsObject() rule!: AssignmentRuleInput['rule'];
  @IsOptional() @Matches(/^\d{4}-\d{2}-\d{2}$/) dueDate?: string;
  @IsOptional() @IsArray() @ArrayMaxSize(12) @ArrayUnique() @IsInt({ each: true }) @Min(-365, { each: true }) @Max(365, { each: true }) reminderOffsets?: number[];
}

export class LearningNominationInput {
  @IsUUID('4') employeeId!: string;
  @IsUUID('4') courseVersionId!: string;
  @IsOptional() @Matches(/^\d{4}-\d{2}-\d{2}$/) dueDate?: string;
  @IsOptional() @IsArray() @ArrayMaxSize(12) @ArrayUnique() @IsInt({ each: true }) @Min(-365, { each: true }) @Max(365, { each: true }) reminderOffsets?: number[];
  @IsString() @MinLength(3) @MaxLength(2000) rationale!: string;
}

export class LearningCampaignInput {
  @IsUUID('4') courseVersionId!: string;
  @IsObject() rule!: AssignmentRuleInput['rule'];
  @IsIn(['SNAPSHOT', 'DYNAMIC']) audienceMode!: 'SNAPSHOT' | 'DYNAMIC';
  @IsISO8601() startsAt!: string;
  @IsOptional() @IsInt() @Min(1) @Max(365) repeatEveryDays?: number;
  @IsOptional() @IsISO8601() endsAt?: string;
  @IsInt() @Min(1) @Max(365) dueDays!: number;
  @IsOptional() @IsArray() @ArrayMaxSize(12) @ArrayUnique() @IsInt({ each: true }) @Min(-365, { each: true }) @Max(365, { each: true }) reminderOffsets?: number[];
}

export class LearningCampaignEnabledInput {
  @IsBoolean() enabled!: boolean;
}

export class LearningAudienceSegmentInput {
  @IsString() @MinLength(1) @MaxLength(100) name!: string;
  @IsObject() rule!: AssignmentRuleInput['rule'];
}

export class LearningSessionInput {
  @IsUUID('4') courseId!: string;
  @IsIn(['LIVE_ONLINE', 'IN_PERSON', 'HYBRID']) mode!: 'LIVE_ONLINE' | 'IN_PERSON' | 'HYBRID';
  @IsISO8601() startsAt!: string;
  @IsISO8601() endsAt!: string;
  @IsString() @MaxLength(80) timeZone!: string;
  @IsOptional() @IsString() @MaxLength(300) location?: string;
  @IsOptional() @IsString() @MaxLength(2000) meetingUrl?: string;
  @IsOptional() @IsInt() @Min(1) @Max(5000) capacity?: number;
}

export class LearningSessionUpdateInput {
  @IsOptional() @IsIn(['LIVE_ONLINE', 'IN_PERSON', 'HYBRID']) mode?: 'LIVE_ONLINE' | 'IN_PERSON' | 'HYBRID';
  @IsOptional() @IsISO8601() startsAt?: string;
  @IsOptional() @IsISO8601() endsAt?: string;
  @IsOptional() @IsString() @MaxLength(80) timeZone?: string;
  @IsOptional() @IsString() @MaxLength(300) location?: string;
  @IsOptional() @IsString() @MaxLength(2000) meetingUrl?: string;
  @IsOptional() @IsInt() @Min(1) @Max(5000) capacity?: number | null;
}

export class LearningCourseReviewInput {
  @IsIn(['APPROVE', 'REQUEST_CHANGES']) decision!: 'APPROVE' | 'REQUEST_CHANGES';
  @IsOptional() @IsString() @MaxLength(2000) comment?: string;
}

export class CheckInInput {
  @IsString() @MaxLength(200) token!: string;
}
export class AttendanceStatusInput {
  @IsIn(['ATTENDED', 'ABSENT']) status!: 'ATTENDED' | 'ABSENT';
}

export class AssessmentInput {
  @IsString() @MaxLength(200) title!: string;
  @IsInt() @Min(0) @Max(100) passPercent!: number;
  @IsOptional() @IsArray() @ArrayMaxSize(100) @IsObject({ each: true }) questions?: Array<Record<string, unknown>>;
  @IsOptional() @IsArray() @ArrayMaxSize(100) @IsUUID('4', { each: true }) bankItemIds?: string[];
}
export class QuestionBankItemInput {
  @IsIn(['single_choice', 'multiple_choice', 'true_false', 'fill_blank', 'written']) type!: string;
  @IsOptional() @IsString() @MaxLength(100) category?: string;
  @IsObject() question!: Record<string, unknown>;
}

export class LearningPathInput {
  @IsString() @MaxLength(200) title!: string;
  @IsOptional() @IsString() @MaxLength(2000) summary?: string;
  @IsArray() @ArrayMaxSize(100) @IsObject({ each: true }) courses!: Array<{ courseVersionId: string; required?: boolean; prerequisiteCourseVersionIds?: string[] }>;
}

export class AssessmentAttemptInput {
  @IsObject() answers!: Record<string, unknown>;
  @IsOptional() @IsUUID('4') assignmentId?: string;
}
export class AssessmentReviewInput {
  @IsInt() @Min(0) @Max(100) scorePercent!: number;
  @IsBoolean() passed!: boolean;
}

export class SurveyInput {
  @IsString() @MaxLength(200) title!: string;
  @IsArray() @ArrayMaxSize(100) @IsObject({ each: true }) questions!: Array<Record<string, unknown>>;
  @IsBoolean() anonymous!: boolean;
}

export class SurveyResponseInput {
  @IsObject() answers!: Record<string, unknown>;
  @IsOptional() @IsUUID('4') assignmentId?: string;
}

export class CredentialRevocationInput {
  @IsString() @MinLength(3) @MaxLength(1000) reason!: string;
}

export class LearningCompetencyEvidenceReviewInput {
  @IsIn(['APPROVE', 'REJECT']) decision!: 'APPROVE' | 'REJECT';
  @IsOptional() @IsInt() @Min(1) @Max(100) level?: number;
  @IsOptional() @IsString() @MinLength(3) @MaxLength(2000) note?: string;
}

export class LearningAnalyticsQuery {
  @IsOptional() @Matches(/^\d{4}-\d{2}-\d{2}$/) from?: string;
  @IsOptional() @Matches(/^\d{4}-\d{2}-\d{2}$/) to?: string;
  @IsOptional() @IsUUID('4') courseVersionId?: string;
  @IsOptional() @IsUUID('4') orgUnitId?: string;
  @IsOptional() @IsUUID('4') positionId?: string;
}

export class TrainerNoteInput {
  @IsUUID('4') employeeId!: string;
  @IsOptional() @IsUUID('4') sessionId?: string;
  @IsString() @MaxLength(4000) note!: string;
}
