import { IsIn, IsInt, IsISO8601, IsNumber, IsOptional, IsString, IsUUID, Max, MaxLength, Min, MinLength } from 'class-validator';
import { Type } from 'class-transformer';

export class CreatePerformanceCycleInput {
  @IsString() @MinLength(1) @MaxLength(160) name!: string;
  @IsISO8601() startsAt!: string;
  @IsISO8601() endsAt!: string;
}
export class PerformanceCycleStatusInput {
  @IsInt() @Min(1) expectedVersion!: number;
  @IsIn(['OPEN', 'CLOSED']) status!: 'OPEN' | 'CLOSED';
}
export class CreatePerformanceReviewInput {
  @IsUUID('4') employeeId!: string;
  @IsUUID('4') cycleId!: string;
}
export class CreatePerformanceGoalInput {
  @IsString() @MinLength(1) @MaxLength(200) title!: string;
  @IsString() @MinLength(1) @MaxLength(2000) target!: string;
  @IsInt() @Min(1) @Max(100) weight!: number;
}
export class PerformanceGoalResultInput {
  @IsInt() @Min(1) expectedVersion!: number;
  @IsString() @MaxLength(2000) result!: string;
}
export class PerformanceSelfSubmitInput {
  @IsInt() @Min(1) expectedVersion!: number;
  @IsString() @MinLength(1) @MaxLength(4000) summary!: string;
}
export class PerformanceManagerSubmitInput extends PerformanceSelfSubmitInput {
  @Type(() => Number) @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) @Max(5) score!: number;
}
export class PerformanceResponseInput {
  @IsInt() @Min(1) expectedVersion!: number;
  @IsIn(['ACKNOWLEDGED', 'APPEALED']) status!: 'ACKNOWLEDGED' | 'APPEALED';
  @IsOptional() @IsString() @MinLength(3) @MaxLength(2000) note?: string;
}
export class PerformanceAppealResolutionInput {
  @IsInt() @Min(1) expectedVersion!: number;
  @IsIn(['UPHELD', 'REVISED']) outcome!: 'UPHELD' | 'REVISED';
  @IsString() @MinLength(3) @MaxLength(2000) note!: string;
  @IsOptional() @Type(() => Number) @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) @Max(5) score?: number;
  @IsOptional() @IsString() @MinLength(1) @MaxLength(4000) summary?: string;
}
