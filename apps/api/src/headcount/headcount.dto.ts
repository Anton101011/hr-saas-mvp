import { IsDateString, IsEmail, IsIn, IsInt, IsNumber, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min, MinLength, ValidateIf } from 'class-validator';
import { Type } from 'class-transformer';

export class HCBudgetInput {
  @IsUUID('4') orgUnitId!: string;
  @IsUUID('4') positionId!: string;
  @Type(() => Number) @IsInt() @Min(2000) fiscalYear!: number;
  @Type(() => Number) @IsInt() @Min(0) plannedCount!: number;
}

export class HCRequestInput {
  @IsUUID('4') budgetId!: string;
  @IsUUID('4') orgUnitId!: string;
  @IsUUID('4') positionId!: string;
  @Type(() => Number) @IsInt() @Min(1) requestedCount!: number;
  @IsString() @MinLength(1) @MaxLength(1000) reason!: string;
  @IsDateString({ strict: true }) @Matches(/^\d{4}-\d{2}-\d{2}$/) neededBy!: string;
}

export class CandidateInput {
  @IsUUID('4') hcRequestId!: string;
  @IsString() @Matches(/\S/) @MinLength(1) @MaxLength(160) fullName!: string;
  @IsOptional() @IsEmail() @MaxLength(254) email?: string | null;
  @IsOptional() @IsString() @MaxLength(64) phone?: string | null;
}

export class OfferInput {
  @IsOptional() @IsNumber({ maxDecimalPlaces: 3 }) @Min(0.001) @Max(1)
  workloadFte?: number;
  @IsUUID('4') candidateId!: string;
  @IsUUID('4') hcRequestId!: string;
  @IsDateString({ strict: true }) @Matches(/^\d{4}-\d{2}-\d{2}$/) plannedHireDate!: string;
  @IsString() @MinLength(1) @MaxLength(60) employmentType!: string;
  @IsString() @MinLength(1) @MaxLength(120) workLocation!: string;
}

export class OfferStatusInput {
  @IsOptional() @IsInt() @Min(1) expectedVersion?: number;
  @IsOptional() @IsString() @MaxLength(500)
  reason?: string;
  @IsIn(['SENT', 'ACCEPTED', 'DECLINED', 'CANCELLED']) status!: 'SENT' | 'ACCEPTED' | 'DECLINED' | 'CANCELLED';
}

export class RecruitingPaginationQuery {
  @IsOptional() @IsString() page?: string;
  @IsOptional() @IsString() pageSize?: string;
}
export class RecruitingPageQuery extends RecruitingPaginationQuery {
  @IsOptional() @IsString() @MaxLength(100) search?: string;
}
export class RecruitingCandidateQuery extends RecruitingPageQuery {
  @IsOptional() @IsUUID('4') hcRequestId?: string;
  @IsOptional() @IsIn(['NEW', 'SCREENING', 'OFFERED', 'HIRED', 'REJECTED']) status?: 'NEW' | 'SCREENING' | 'OFFERED' | 'HIRED' | 'REJECTED';
}
export class RecruitingOfferQuery extends RecruitingPaginationQuery {
  @IsOptional() @IsUUID('4') hcRequestId?: string;
  @IsOptional() @IsUUID('4') candidateId?: string;
  @IsOptional() @IsIn(['DRAFT', 'SENT', 'ACCEPTED', 'DECLINED', 'EXPIRED', 'CANCELLED']) status?: 'DRAFT' | 'SENT' | 'ACCEPTED' | 'DECLINED' | 'EXPIRED' | 'CANCELLED';
}
export class RecruitingCandidateUpdate {
  @IsInt() @Min(1) expectedVersion!: number;
  @ValidateIf((_object, value) => value !== undefined) @IsString() @Matches(/\S/) @MaxLength(160) fullName?: string;
  @IsOptional() @IsEmail() @MaxLength(254) email?: string | null;
  @IsOptional() @IsString() @MaxLength(64) phone?: string | null;
  @ValidateIf((_object, value) => value !== undefined) @IsIn(['SCREENING', 'REJECTED']) status?: 'SCREENING' | 'REJECTED';
}
export class RecruitingOfferStatusInput {
  @IsInt() @Min(1) expectedVersion!: number;
  @IsOptional() @IsString() @MaxLength(500) reason?: string;
  @IsIn(['SENT', 'ACCEPTED', 'DECLINED', 'CANCELLED']) status!: 'SENT' | 'ACCEPTED' | 'DECLINED' | 'CANCELLED';
}
