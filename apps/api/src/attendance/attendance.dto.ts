import { ArrayMaxSize, ArrayNotEmpty, ArrayUnique, IsArray, IsBoolean, IsIn, IsInt, IsNumber, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min, ValidateIf, ValidateNested } from 'class-validator';
import { Type } from 'class-transformer';

export class AttendanceSettingsInput {
  @IsInt() @Min(1) expectedVersion!: number;
  @IsString() @MaxLength(100) timeZone!: string;
}
export class CalendarHolidayInput {
  @IsString() @Matches(/^\d{4}-\d{2}-\d{2}$/) date!: string;
  @IsString() @Matches(/\S/) @MaxLength(120) name!: string;
}
export class WorkCalendarInput {
  @IsString() @Matches(/\S/) @MaxLength(40) code!: string;
  @IsString() @Matches(/\S/) @MaxLength(120) name!: string;
  @IsString() @Matches(/^\d{4}-\d{2}-\d{2}$/) effectiveFrom!: string;
  @IsString() @MaxLength(100) timeZone!: string;
  @IsArray() @ArrayNotEmpty() @ArrayUnique() @ArrayMaxSize(7) @IsInt({ each: true }) @Min(0, { each: true }) @Max(6, { each: true }) workWeekDays!: number[];
  @IsString() @Matches(/^([01]\d|2[0-3]):[0-5]\d$/) dayStart!: string;
  @IsString() @Matches(/^([01]\d|2[0-3]):[0-5]\d$/) dayEnd!: string;
  @IsOptional() @IsString() @Matches(/^([01]\d|2[0-3]):[0-5]\d$/) breakStart?: string;
  @IsOptional() @IsString() @Matches(/^([01]\d|2[0-3]):[0-5]\d$/) breakEnd?: string;
  @IsArray() @ArrayMaxSize(500) @ValidateNested({ each: true }) @Type(() => CalendarHolidayInput) holidays!: CalendarHolidayInput[];
}
export class WorkCalendarVersionInput {
  @IsString() @Matches(/^\d{4}-\d{2}-\d{2}$/) effectiveFrom!: string;
  @IsString() @MaxLength(100) timeZone!: string;
  @IsArray() @ArrayNotEmpty() @ArrayUnique() @ArrayMaxSize(7) @IsInt({ each: true }) @Min(0, { each: true }) @Max(6, { each: true }) workWeekDays!: number[];
  @IsString() @Matches(/^([01]\d|2[0-3]):[0-5]\d$/) dayStart!: string;
  @IsString() @Matches(/^([01]\d|2[0-3]):[0-5]\d$/) dayEnd!: string;
  @IsOptional() @IsString() @Matches(/^([01]\d|2[0-3]):[0-5]\d$/) breakStart?: string;
  @IsOptional() @IsString() @Matches(/^([01]\d|2[0-3]):[0-5]\d$/) breakEnd?: string;
  @IsArray() @ArrayMaxSize(500) @ValidateNested({ each: true }) @Type(() => CalendarHolidayInput) holidays!: CalendarHolidayInput[];
}
export class WorkCalendarDraftUpdateInput extends WorkCalendarVersionInput {
  @IsInt() @Min(1) expectedRevision!: number;
}
export class PublishCalendarVersionInput {
  @IsInt() @Min(1) expectedRevision!: number;
}
export class LeavePolicyInput {
  @IsUUID('4') leaveTypeId!: string;
  @IsUUID('4') calendarVersionId!: string;
  @IsIn(['TENANT', 'ORG_UNIT', 'POSITION']) scopeType!: 'TENANT' | 'ORG_UNIT' | 'POSITION';
  @IsOptional() @IsUUID('4') orgUnitId?: string;
  @IsOptional() @IsUUID('4') positionId?: string;
  @IsString() @Matches(/^\d{4}-\d{2}-\d{2}$/) effectiveFrom!: string;
  @IsOptional() @IsString() @Matches(/^\d{4}-\d{2}-\d{2}$/) effectiveTo?: string;
  @IsIn(['WORKDAY', 'HALF_DAY', 'HOUR']) unit!: 'WORKDAY' | 'HALF_DAY' | 'HOUR';
  @IsInt() @Min(0) minimumNoticeMinutes!: number;
  @IsOptional() @IsNumber() @Min(0.0001) maximumConsecutiveUnits?: number;
  @IsBoolean() allowOverlap!: boolean;
  @IsBoolean() requireSufficientBalance!: boolean;
}
export class LeavePolicyDraftUpdateInput {
  @IsInt() @Min(1) expectedRevision!: number;
  @IsOptional() @IsUUID('4') leaveTypeId?: string;
  @IsOptional() @IsUUID('4') calendarVersionId?: string;
  @IsOptional() @IsIn(['TENANT', 'ORG_UNIT', 'POSITION']) scopeType?: 'TENANT' | 'ORG_UNIT' | 'POSITION';
  @IsOptional() @IsUUID('4') orgUnitId?: string | null;
  @IsOptional() @IsUUID('4') positionId?: string | null;
  @IsOptional() @IsString() @Matches(/^\d{4}-\d{2}-\d{2}$/) effectiveFrom?: string;
  @IsOptional() @IsString() @Matches(/^\d{4}-\d{2}-\d{2}$/) effectiveTo?: string | null;
  @IsOptional() @IsIn(['WORKDAY', 'HALF_DAY', 'HOUR']) unit?: 'WORKDAY' | 'HALF_DAY' | 'HOUR';
  @IsOptional() @IsInt() @Min(0) minimumNoticeMinutes?: number;
  @IsOptional() @IsNumber() @Min(0.0001) maximumConsecutiveUnits?: number | null;
  @IsOptional() @IsBoolean() allowOverlap?: boolean;
  @IsOptional() @IsBoolean() requireSufficientBalance?: boolean;
}
export class PublishLeavePolicyInput {
  @IsInt() @Min(1) expectedRevision!: number;
}
export class LeaveTypeInput {
  @IsString() @Matches(/\S/) @MaxLength(40) code!: string;
  @IsString() @Matches(/\S/) @MaxLength(120) name!: string;
  @IsOptional() @IsIn(['WORKDAY', 'HALF_DAY', 'HOUR']) unit?: 'WORKDAY' | 'HALF_DAY' | 'HOUR';
  @IsOptional() @IsBoolean() requiresAttachment?: boolean;
}
export class LeaveTypeUpdateInput {
  @IsInt() @Min(1) expectedVersion!: number;
  @ValidateIf((_, value) => value !== undefined) @IsString() @Matches(/\S/) @MaxLength(120) name?: string;
  @ValidateIf((_, value) => value !== undefined) @IsBoolean() active?: boolean;
  @ValidateIf((_, value) => value !== undefined) @IsBoolean() requiresAttachment?: boolean;
}
export class LeaveBalanceAdjustmentInput {
  @IsUUID('4') employeeId!: string;
  @IsUUID('4') leaveTypeId!: string;
  @IsIn(['WORKDAY', 'HALF_DAY', 'HOUR']) unit!: 'WORKDAY' | 'HALF_DAY' | 'HOUR';
  @IsIn(['CREDIT', 'DEBIT']) direction!: 'CREDIT' | 'DEBIT';
  @IsNumber() @Min(0.0001) amount!: number;
  @IsUUID('4') idempotencyKey!: string;
  @IsString() @Matches(/\S/) @MaxLength(500) reason!: string;
}
export class LeaveBalanceImportRowInput {
  @IsString() @Matches(/\S/) @MaxLength(100) employeeNo!: string;
  @IsString() @Matches(/\S/) @MaxLength(40) leaveTypeCode!: string;
  @IsIn(['WORKDAY', 'HALF_DAY', 'HOUR']) unit!: 'WORKDAY' | 'HALF_DAY' | 'HOUR';
  @IsString() @MaxLength(32) amount!: string;
}
export class LeaveBalanceImportPreviewInput {
  @IsArray() @ArrayNotEmpty() @ArrayMaxSize(500) @ValidateNested({ each: true }) @Type(() => LeaveBalanceImportRowInput) rows!: LeaveBalanceImportRowInput[];
}
export class LeaveBalanceImportInput extends LeaveBalanceImportPreviewInput {
  @IsString() @Matches(/^[a-f0-9]{64}$/) fingerprint!: string;
}
export class LeaveBalanceEmployeesQuery {
  @IsOptional() @IsString() page?: string;
  @IsOptional() @IsString() pageSize?: string;
  @IsOptional() @IsString() @MaxLength(100) search?: string;
}
export class LeaveBalanceEntriesQuery {
  @IsOptional() @IsString() page?: string;
  @IsOptional() @IsString() pageSize?: string;
}
export class LeaveTypesQuery {
  @IsOptional() @IsIn(['true', 'false']) includeInactive?: string;
}
export class AttendanceListQuery {
  @IsOptional() @IsString() page?: string;
  @IsOptional() @IsString() pageSize?: string;
  @IsOptional() @IsIn(['true', 'false']) mine?: string;
  @IsOptional() @IsUUID('4') employeeId?: string;
}
/** Supporting document (atestado): base64 JPEG, PNG or PDF, at most 2 MB once decoded. */
export class LeaveAttachmentInput {
  @IsIn(['image/jpeg', 'image/png', 'application/pdf']) mime!: string;
  @IsString() @MaxLength(2_800_000) data!: string;
}
export class LeaveInput {
  @IsUUID('4') leaveTypeId!: string;
  @IsString() startAt!: string;
  @IsString() endAt!: string;
  @IsString() @Matches(/\S/) @MaxLength(1000) reason!: string;
  @IsOptional() @ValidateNested() @Type(() => LeaveAttachmentInput) attachment?: LeaveAttachmentInput;
}
export class CorrectionInput {
  @IsString() workDate!: string;
  @IsString() requestedAt!: string;
  @IsString() @Matches(/\S/) @MaxLength(1000) reason!: string;
}
