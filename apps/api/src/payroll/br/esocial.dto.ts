import { IsBoolean, IsIn, IsInt, IsObject, IsOptional, IsString, Matches, Max, MaxLength, Min } from 'class-validator';

const MONTH = /^2\d{3}-(0[1-9]|1[0-2])$/;
const MONTH_OR_YEAR = /^2\d{3}(-(0[1-9]|1[0-2]))?$/;

/** eSocial employer settings; rubricOverrides maps a payroll code (see the rubrics list) to the fields it changes. */
export class EsocialConfigInput {
  @IsString() @MaxLength(20) employerDocument!: string;
  @IsString() @MaxLength(20) establishmentDocument!: string;
  @IsString() @Matches(/^\S(.{0,28}\S)?$/) lotacaoCode!: string;
  @IsOptional() @IsString() @Matches(/^[A-Za-z0-9_.-]{1,8}$/) rubricTable?: string;
  @IsIn([1, 2]) environment!: 1 | 2;
  @IsOptional() @IsString() @Matches(/^\d{3}$/) categoryCode?: string;
  @IsOptional() @IsInt() @Min(1) @Max(4) exposureGrade?: number;
  @IsOptional() @IsObject() rubricOverrides?: Record<string, Record<string, string>>;
  @IsOptional() @IsInt() @Min(1) expectedVersion?: number;
}

export class EsocialRubricExportInput {
  /** First month the rubrics are valid (iniValid). */
  @IsString() @Matches(MONTH) iniValid!: string;
  @IsOptional() @IsBoolean() dryRun?: boolean;
}

export class EsocialRemunExportInput {
  /** AAAA-MM for the monthly payroll (with vacation receipts and the 13th advance paid that month), AAAA for the 13th. */
  @IsString() @Matches(MONTH_OR_YEAR) perApur!: string;
  @IsOptional() @IsBoolean() dryRun?: boolean;
}

export class EsocialPaymentExportInput {
  /** Month of the payment dates, from the bank's return files. */
  @IsString() @Matches(MONTH) perApur!: string;
  @IsOptional() @IsBoolean() dryRun?: boolean;
}

export class EsocialExportListQuery {
  @IsOptional() @Matches(/^\d+$/) page?: string;
  @IsOptional() @Matches(/^\d+$/) pageSize?: string;
}

export class EsocialDownloadQuery {
  @IsOptional() @IsIn(['true', 'false']) signed?: string;
}
