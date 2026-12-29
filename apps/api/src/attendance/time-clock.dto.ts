import { ArrayMaxSize, ArrayNotEmpty, IsArray, IsBoolean, IsIn, IsInt, IsLatitude, IsLongitude, IsObject, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min, ValidateNested } from 'class-validator';
import { Type } from 'class-transformer';
import { TIME_BANK_MODES } from './time-bank';

const day = /^\d{4}-\d{2}-\d{2}$/;
const clock = /^([01]\d|2[0-3]):[0-5]\d$/;
const iso = /^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,3})?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/;
export const ROSTER_KINDS = ['WORK', 'REST', 'DSR', 'HOLIDAY', 'COMPENSATION'] as const;
export const WORK_PATTERNS = ['6x1', '5x2', '12x36', 'ROSTER'] as const;
export const GEOFENCE_MODES = ['OFF', 'WARN'] as const;
export const CLOCK_KINDS = ['REP_P', 'REP_C'] as const;
const employerDocumentPattern = /^[0-9A-Za-z][0-9A-Za-z.\/\- ]{9,19}$/;

export class TimeMarkInput {
  @IsUUID('4') idempotencyKey!: string;
  /** Only honoured for offline marks; online marks always use server time. */
  @IsOptional() @IsString() @Matches(iso) markedAt?: string;
  @IsOptional() @IsBoolean() offline?: boolean;
  @IsOptional() @IsLatitude() latitude?: number;
  @IsOptional() @IsLongitude() longitude?: number;
  @IsOptional() @IsInt() @Min(0) @Max(100000) accuracyMeters?: number;
  @IsOptional() @IsString() @MaxLength(120) deviceId?: string;
  @IsOptional() @IsIn(['MOBILE', 'WEB']) source?: 'MOBILE' | 'WEB';
}
export class TimeMarkSyncInput {
  @IsArray() @ArrayNotEmpty() @ArrayMaxSize(100) @ValidateNested({ each: true }) @Type(() => TimeMarkInput) marks!: TimeMarkInput[];
}
export class DateRangeQuery {
  @IsOptional() @IsString() @Matches(day) from?: string;
  @IsOptional() @IsString() @Matches(day) to?: string;
  @IsOptional() @IsUUID('4') employeeId?: string;
  @IsOptional() @IsString() @MaxLength(20) status?: string;
  @IsOptional() @IsString() @Matches(/^\d{1,6}$/) page?: string;
  @IsOptional() @IsString() @Matches(/^\d{1,3}$/) pageSize?: string;
}
export class TimeClockInput {
  @IsString() @Matches(/^[A-Za-z0-9_-]{1,40}$/) code!: string;
  @IsString() @Matches(/\S/) @MaxLength(120) name!: string;
  @IsString() @MaxLength(100) timeZone!: string;
  @IsOptional() @IsIn(CLOCK_KINDS) kind?: string;
  /** REP-C "número de fabricação" exactly as in the device's AFD header. */
  @IsOptional() @IsString() @Matches(/^[0-9A-Za-z]{1,17}$/) serialNumber?: string;
  /** CNPJ (numeric or, since July 2026, alphanumeric) or CPF; punctuation allowed, check digits verified. */
  @IsOptional() @IsString() @Matches(employerDocumentPattern) employerDocument?: string;
  @IsOptional() @IsString() @MaxLength(150) employerName?: string;
  @IsOptional() @IsString() @MaxLength(17) inpiRegistration?: string;
  /** REP-C: branch org unit whose employees are enrolled on the device; null unbinds it. */
  @IsOptional() @IsUUID('4') orgUnitId?: string | null;
  @IsOptional() @IsBoolean() active?: boolean;
  @IsOptional() @IsInt() @Min(1) expectedVersion?: number;
}
export class ClockImportRow {
  @IsString() @Matches(/^[A-Za-z0-9_-]{1,40}$/) code!: string;
  @IsString() @Matches(/\S/) @MaxLength(120) name!: string;
  @IsOptional() @IsString() @MaxLength(100) timeZone?: string;
  @IsOptional() @IsIn(CLOCK_KINDS) kind?: string;
  /** REP-C "número de fabricação" exactly as in the device's AFD header. */
  @IsOptional() @IsString() @Matches(/^[0-9A-Za-z]{1,17}$/) serialNumber?: string;
  @IsOptional() @IsString() @Matches(employerDocumentPattern) employerDocument?: string;
  @IsOptional() @IsString() @MaxLength(150) employerName?: string;
  @IsOptional() @IsString() @MaxLength(17) inpiRegistration?: string;
  /** Org unit of the branch; its employees (and sub-units) are pointed at this clock. */
  @IsOptional() @IsString() @MaxLength(60) orgUnitCode?: string;
  @IsOptional() @IsString() @Matches(/^[A-Za-z0-9_-]{1,40}$/) ruleSetCode?: string;
  @IsOptional() @IsBoolean() active?: boolean;
}
export class ClockImportInput {
  @IsArray() @ArrayNotEmpty() @ArrayMaxSize(2000) @ValidateNested({ each: true }) @Type(() => ClockImportRow) rows!: ClockImportRow[];
  @IsOptional() @IsBoolean() dryRun?: boolean;
}
export class ProfileAssignInput {
  @IsArray() @ArrayNotEmpty() @ArrayMaxSize(200) @IsUUID('4', { each: true }) orgUnitIds!: string[];
  @IsOptional() @IsBoolean() includeDescendants?: boolean;
  @IsOptional() @IsUUID('4') timeClockId?: string;
  @IsOptional() @IsString() @Matches(/^[A-Za-z0-9_-]{1,40}$/) ruleSetCode?: string;
  @IsOptional() @IsUUID('4') defaultShiftId?: string;
  @IsOptional() @IsIn(WORK_PATTERNS) workPattern?: string;
}
export class AejQuery {
  @IsString() @Matches(day) from!: string;
  @IsString() @Matches(day) to!: string;
  /** Employer establishment (CNPJ/CPF) the AEJ is generated for; every clock with this document is included. */
  @IsString() @Matches(employerDocumentPattern) employerDocument!: string;
}
export class SiteInput {
  @IsString() @Matches(/^[A-Za-z0-9_-]{1,40}$/) code!: string;
  @IsString() @Matches(/\S/) @MaxLength(120) name!: string;
  @IsLatitude() latitude!: number;
  @IsLongitude() longitude!: number;
  @IsInt() @Min(10) @Max(5000) radiusMeters!: number;
  @IsString() @MaxLength(100) timeZone!: string;
  @IsOptional() @IsString() @Matches(/^[A-Z]{2}$/) countryCode?: string;
  @IsOptional() @IsString() @Matches(/^([A-Z]{2})?$/) stateCode?: string;
  @IsOptional() @IsString() @Matches(/^(\d{7})?$/) cityCode?: string;
  @IsOptional() @IsUUID('4') orgUnitId?: string;
  @IsOptional() @IsBoolean() active?: boolean;
  @IsOptional() @IsInt() @Min(1) expectedVersion?: number;
}
export class ShiftInput {
  @IsString() @Matches(/^[A-Za-z0-9_-]{1,40}$/) code!: string;
  @IsString() @Matches(/\S/) @MaxLength(120) name!: string;
  @IsString() @Matches(clock) startTime!: string;
  @IsString() @Matches(clock) endTime!: string;
  @IsInt() @Min(0) @Max(240) breakMinutes!: number;
  @IsOptional() @IsString() @Matches(/^(([01]\d|2[0-3]):[0-5]\d)?$/) breakStartTime?: string;
  @IsOptional() @IsBoolean() active?: boolean;
  @IsOptional() @IsInt() @Min(1) expectedVersion?: number;
}
export class TimeProfileInput {
  @IsOptional() @IsString() @Matches(/^(\d{11})?$/) documentNumber?: string;
  @IsOptional() @IsString() @Matches(/^(\d{11})?$/) pisNumber?: string;
  @IsOptional() @IsUUID('4') timeClockId?: string | null;
  @IsOptional() @IsUUID('4') siteId?: string | null;
  @IsOptional() @IsUUID('4') defaultShiftId?: string | null;
  @IsOptional() @IsString() @Matches(/^[A-Za-z0-9_-]{1,40}$/) ruleSetCode?: string;
  @IsOptional() @IsIn(WORK_PATTERNS) workPattern?: string;
  @IsOptional() @IsInt() @Min(60) @Max(4320) weeklyContractMinutes?: number;
  @IsOptional() @IsIn(GEOFENCE_MODES) geofenceMode?: string;
  @IsOptional() @IsBoolean() fieldWork?: boolean;
  @IsOptional() @IsBoolean() allowOffline?: boolean;
  @IsOptional() @IsBoolean() motorcycleCourier?: boolean;
  @IsOptional() @IsIn(TIME_BANK_MODES) timeBankMode?: string;
  @IsOptional() @IsString() @MaxLength(120) timeBankAgreementRef?: string;
  @IsOptional() @IsInt() @Min(1) expectedVersion?: number;
}
export class BankAdjustInput {
  @IsUUID('4') employeeId!: string;
  /** Signed minutes: positive adds credit (needs expiresOn), negative removes it. */
  @IsInt() @Min(-100 * 60) @Max(500 * 60) minutes!: number;
  @IsOptional() @IsString() @Matches(day) expiresOn?: string;
  @IsString() @Matches(/\S/) @MaxLength(500) reason!: string;
}
export class BankSettleInput {
  @IsUUID('4') employeeId!: string;
  @IsString() @Matches(/\S/) @MaxLength(500) reason!: string;
}
export class RosterEntryInput {
  @IsUUID('4') employeeId!: string;
  @IsString() @Matches(day) workDate!: string;
  @IsIn(ROSTER_KINDS) dayType!: string;
  @IsOptional() @IsUUID('4') shiftId?: string | null;
  @IsOptional() @IsString() @MaxLength(200) note?: string;
}
export class RosterUpsertInput {
  @IsArray() @ArrayNotEmpty() @ArrayMaxSize(2000) @ValidateNested({ each: true }) @Type(() => RosterEntryInput) entries!: RosterEntryInput[];
}
export class RosterGenerateInput {
  @IsArray() @ArrayNotEmpty() @ArrayMaxSize(500) @IsUUID('4', { each: true }) employeeIds!: string[];
  @IsString() @Matches(day) from!: string;
  @IsString() @Matches(day) to!: string;
  @IsIn(['6x1', '5x2', '12x36']) pattern!: '6x1' | '5x2' | '12x36';
  @IsUUID('4') shiftId!: string;
  /** For 6x1: weekday (0=Sunday) of the weekly rest. For 12x36: 0 starts working on `from`, 1 starts resting. */
  @IsOptional() @IsInt() @Min(0) @Max(6) restWeekday?: number;
  @IsOptional() @IsBoolean() overwriteManual?: boolean;
}
export class HolidayInput {
  @IsString() @Matches(day) date!: string;
  @IsString() @Matches(/\S/) @MaxLength(120) name!: string;
  @IsOptional() @IsString() @Matches(/^[A-Z]{2}$/) countryCode?: string;
  @IsOptional() @IsString() @Matches(/^([A-Z]{2})?$/) stateCode?: string;
  @IsOptional() @IsString() @Matches(/^(\d{7})?$/) cityCode?: string;
  @IsOptional() @IsBoolean() optional?: boolean;
}
export class HolidaySeedInput {
  @IsInt() @Min(2000) @Max(2100) year!: number;
  /** UFs whose state holidays to add; omitted: those of the company's active sites. */
  @IsOptional() @IsArray() @ArrayMaxSize(27) @Matches(/^[A-Z]{2}$/, { each: true }) states?: string[];
}
export class RuleSetInput {
  @IsString() @Matches(/^[A-Za-z0-9_-]{1,40}$/) code!: string;
  @IsString() @Matches(day) effectiveFrom!: string;
  @IsObject() params!: Record<string, unknown>;
  @IsOptional() @IsIn(['PENDING_COUNSEL', 'CONFIRMED']) legalReview?: string;
  @IsOptional() @IsString() @MaxLength(150) name?: string;
  @IsOptional() @IsString() @MaxLength(150) unionName?: string;
  /** Registration of the CCT/ACT in the MTE Mediador system (e.g. SP001234/2026). */
  @IsOptional() @IsString() @MaxLength(60) agreementRef?: string;
  @IsOptional() @IsString() @Matches(day) validUntil?: string;
}
export class MarkAdjustInput {
  @IsUUID('4') employeeId!: string;
  @IsString() @Matches(iso) markedAt!: string;
  @IsString() @Matches(/\S/) @MaxLength(500) reason!: string;
}
export class ExceptionFixItem {
  @IsUUID('4') employeeId!: string;
  @IsString() @Matches(iso) markedAt!: string;
}
/** Bulk "marcação incluída" from the exception inbox: one reason for up to 100 missing marks. */
export class ExceptionResolveInput {
  @IsArray() @ArrayNotEmpty() @ArrayMaxSize(100) @ValidateNested({ each: true }) @Type(() => ExceptionFixItem) items!: ExceptionFixItem[];
  @IsString() @Matches(/\S/) @MaxLength(500) reason!: string;
}
export class MarkDisregardInput {
  @IsString() @Matches(/\S/) @MaxLength(500) reason!: string;
}
export class ComputeInput {
  @IsString() @Matches(day) from!: string;
  @IsString() @Matches(day) to!: string;
  @IsOptional() @IsArray() @ArrayMaxSize(1000) @IsUUID('4', { each: true }) employeeIds?: string[];
  /** Resume after this employee id (from the previous response's nextCursor). */
  @IsOptional() @IsUUID('4') cursor?: string;
  @IsOptional() @IsInt() @Min(1) @Max(20000) limit?: number;
}
export class PeriodInput {
  @IsString() @Matches(/^[A-Za-z0-9_-]{1,40}$/) code!: string;
  @IsString() @Matches(day) startDate!: string;
  @IsString() @Matches(day) endDate!: string;
}
export class PeriodTransitionInput {
  @IsInt() @Min(1) expectedVersion!: number;
  @IsOptional() @IsString() @MaxLength(500) reason?: string;
}
export class AfdQuery {
  @IsString() @Matches(day) from!: string;
  @IsString() @Matches(day) to!: string;
  @IsUUID('4') timeClockId!: string;
}
export class ProfileListQuery {
  @IsOptional() @IsString() @MaxLength(100) search?: string;
  @IsOptional() @IsString() @Matches(/^\d{1,6}$/) page?: string;
  @IsOptional() @IsString() @Matches(/^\d{1,3}$/) pageSize?: string;
}
export class RosterQuery {
  @IsString() @Matches(day) from!: string;
  @IsString() @Matches(day) to!: string;
  @IsOptional() @IsUUID('4') employeeId?: string;
}
export class DeviceAfdImportInput {
  /** The AFD text as exported by the device (ISO 8859-1 decoded); up to ~100k records per upload. */
  @IsString() @MaxLength(5_000_000) content!: string;
  /** Needed only for a file without header; otherwise the header's serial number picks the device. */
  @IsOptional() @IsUUID('4') timeClockId?: string;
}
export class TimesheetAckInput {
  @IsBoolean() agreed!: boolean;
  /** Required (5+ characters) when disputing. */
  @IsOptional() @IsString() @MaxLength(1000) comment?: string;
  /** Hash of the timesheet the employee was shown. */
  @IsString() @Matches(/^[0-9a-f]{64}$/) contentHash!: string;
}
export class FacePhotoInput {
  /** Base64 JPEG, at most 1 MB once decoded. */
  @IsString() @MaxLength(1_400_000) jpeg!: string;
  /** The employee agreed to the use of their face photo for time marking (LGPD art. 11). */
  @IsBoolean() consent!: boolean;
}
export class PayrollLayoutInput {
  @IsIn(['PROTHEUS', 'RM']) system!: 'PROTHEUS' | 'RM';
  /** Total (OVERTIME_50, NIGHT, …) → TOTVS event code. */
  @IsObject() codes!: Record<string, string>;
  /** Org unit code → TOTVS branch (filial). */
  @IsOptional() @IsObject() branches?: Record<string, string>;
  @IsOptional() @IsString() @MaxLength(10) defaultBranch?: string;
  @IsOptional() @IsIn(['DECIMAL', 'SEXAGESIMAL']) hoursFormat?: 'DECIMAL' | 'SEXAGESIMAL';
  @IsOptional() @IsInt() @Min(0) expectedVersion?: number;
}
export class DevicePushInput {
  /** AFD records (any type) in NSR order, as the device wrote them. */
  @IsArray() @ArrayNotEmpty() @ArrayMaxSize(5000) @IsString({ each: true }) @MaxLength(400, { each: true }) records!: string[];
}
