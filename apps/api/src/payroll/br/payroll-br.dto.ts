import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsBoolean, IsIn, IsInt, IsNumber, IsObject, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min, ValidateNested } from 'class-validator';

const MONEY = /^\d{1,12}(?:\.\d{1,2})?$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const PERIOD = /^\d{4}-(0[1-9]|1[0-2])$/;

export class CompensationInput {
  @IsString() @Matches(DAY) effectiveFrom!: string;
  @IsIn(['MONTHLY', 'HOURLY']) salaryType!: 'MONTHLY' | 'HOURLY';
  @IsString() @Matches(MONEY) amount!: string;
  @IsOptional() @IsInt() @Min(1) @Max(300) monthlyHours?: number;
  @IsOptional() @IsString() @MaxLength(200) reason?: string;
}

export class CompensationImportRow extends CompensationInput {
  @IsString() @Matches(/^\S{1,100}$/) employeeNo!: string;
}

export class CompensationImportInput {
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(5000) @ValidateNested({ each: true }) @Type(() => CompensationImportRow) rows!: CompensationImportRow[];
  @IsOptional() @IsBoolean() dryRun?: boolean;
}

export class PayrollProfileInput {
  @IsInt() @Min(0) @Max(30) irrfDependents!: number;
  @IsInt() @Min(0) @Max(30) salarioFamiliaChildren!: number;
  @IsBoolean() transportVoucher!: boolean;
  @IsOptional() @IsString() @Matches(MONEY) transportVoucherCost?: string | null;
  @IsOptional() @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) @Max(100) alimonyPercent?: number;
  @IsOptional() @IsInt() @Min(1) expectedVersion?: number;
}

export class TaxTableInput {
  @IsString() @Matches(DAY) effectiveFrom!: string;
  @IsObject() tables!: Record<string, unknown>;
  @IsIn(['PENDING_COUNSEL', 'CONFIRMED']) legalReview!: 'PENDING_COUNSEL' | 'CONFIRMED';
  @IsOptional() @IsString() @MaxLength(300) note?: string;
}

export class PayrollRunInput {
  @IsString() @Matches(PERIOD) period!: string;
  @IsOptional() @IsIn(['MONTHLY', 'THIRTEENTH_FIRST', 'THIRTEENTH_SECOND']) kind?: 'MONTHLY' | 'THIRTEENTH_FIRST' | 'THIRTEENTH_SECOND';
  @IsOptional() @IsUUID('4') attendancePeriodId?: string;
}

export class VacationInput {
  @IsUUID('4') employeeId!: string;
  @IsString() @Matches(DAY) startDate!: string;
  @IsInt() @Min(5) @Max(30) days!: number;
  @IsOptional() @IsInt() @Min(0) @Max(10) abonoDays?: number;
  @IsOptional() @IsInt() @Min(0) @Max(366) unjustifiedAbsences?: number;
}

/**
 * Vacation history from the previous payroll system. A row without startDate and days settles every acquisition
 * period that starts before acquisitionStart. A row with them is one vacation taken; its amounts come from the legacy
 * receipt and are used only for the INSS of a month still open here.
 */
export class VacationHistoryRow {
  @IsString() @Matches(/^\S{1,100}$/) employeeNo!: string;
  @IsString() @Matches(DAY) acquisitionStart!: string;
  @IsOptional() @IsString() @Matches(DAY) startDate?: string;
  @IsOptional() @IsInt() @Min(1) @Max(30) days?: number;
  @IsOptional() @IsInt() @Min(0) @Max(10) abonoDays?: number;
  @IsOptional() @IsInt() @Min(0) @Max(366) unjustifiedAbsences?: number;
  @IsOptional() @IsString() @Matches(MONEY) remuneration?: string;
  @IsOptional() @IsString() @Matches(MONEY) inss?: string;
}

export class VacationHistoryImportInput {
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(20000) @ValidateNested({ each: true }) @Type(() => VacationHistoryRow) rows!: VacationHistoryRow[];
  @IsOptional() @IsBoolean() dryRun?: boolean;
}

export const TERMINATION_TYPES = ['SEM_JUSTA_CAUSA', 'PEDIDO_DEMISSAO', 'JUSTA_CAUSA', 'ACORDO', 'FIM_CONTRATO'] as const;
export const NOTICE_TYPES = ['INDEMNIFIED', 'WORKED', 'WAIVED', 'NOT_FULFILLED', 'NONE'] as const;

export class TerminationInput {
  @IsUUID('4') employeeId!: string;
  @IsIn(TERMINATION_TYPES) type!: typeof TERMINATION_TYPES[number];
  @IsIn(NOTICE_TYPES) notice!: typeof NOTICE_TYPES[number];
  /** Last day worked; with a worked notice, its last day. */
  @IsString() @Matches(DAY) lastDay!: string;
  /** FGTS account balance for termination purposes, from the Caixa statement (before this settlement's deposits). */
  @IsOptional() @IsString() @Matches(MONEY) fgtsBalance?: string;
  /** Unjustified absences in the acquisition period still running, for the proportional vacation (art. 130). */
  @IsOptional() @IsInt() @Min(0) @Max(366) unjustifiedAbsences?: number;
  @IsOptional() @IsString() @MaxLength(300) reason?: string;
}

export class TerminationListQuery {
  @IsOptional() @IsString() page?: string;
  @IsOptional() @IsString() pageSize?: string;
  @IsOptional() @IsUUID('4') employeeId?: string;
  @IsOptional() @IsIn(['CALCULATED', 'APPROVED', 'CANCELLED']) status?: 'CALCULATED' | 'APPROVED' | 'CANCELLED';
}

export class VacationListQuery {
  @IsOptional() @IsString() page?: string;
  @IsOptional() @IsString() pageSize?: string;
  @IsOptional() @IsString() @Matches(DAY) from?: string;
  @IsOptional() @IsIn(['CALCULATED', 'APPROVED', 'CANCELLED']) status?: 'CALCULATED' | 'APPROVED' | 'CANCELLED';
}

export class PayrollRunVersionInput {
  @IsInt() @Min(1) expectedVersion!: number;
}

export class PayrollRunItemsQuery {
  @IsOptional() @IsString() page?: string;
  @IsOptional() @IsString() pageSize?: string;
  @IsOptional() @IsString() @MaxLength(100) search?: string;
  @IsOptional() @IsIn(['true', 'false']) warningsOnly?: string;
}

export class PayrollEmployeesQuery {
  @IsOptional() @IsString() page?: string;
  @IsOptional() @IsString() pageSize?: string;
  @IsOptional() @IsString() @MaxLength(100) search?: string;
  @IsOptional() @IsIn(['true', 'false']) missingSalary?: string;
}