import { IsIn, IsInt, IsISO8601, IsOptional, IsString, IsUUID, Max, MaxLength, Min, MinLength } from 'class-validator';

export class CreateDevelopmentPlanInput {
  @IsString() @MinLength(1) @MaxLength(200) title!: string;
  @IsOptional() @IsUUID('4') careerTargetProfileId?: string;
  @IsOptional() @IsUUID('4') employeeId?: string;
}
export class CreateDevelopmentGoalInput {
  @IsString() @MinLength(1) @MaxLength(200) title!: string;
  @IsString() @MinLength(1) @MaxLength(2000) description!: string;
  @IsOptional() @IsUUID('4') competencyId?: string;
  @IsOptional() @IsISO8601({ strict: true }) targetDate?: string;
}
export class CreateDevelopmentActionInput {
  @IsIn(['COURSE', 'PROJECT', 'MENTORING', 'OTHER']) type!: 'COURSE' | 'PROJECT' | 'MENTORING' | 'OTHER';
  @IsString() @MinLength(1) @MaxLength(200) title!: string;
  @IsString() @MinLength(1) @MaxLength(2000) details!: string;
  @IsOptional() @IsUUID('4') trainingSessionId?: string;
  @IsOptional() @IsISO8601({ strict: true }) dueAt?: string;
}
export class CompleteDevelopmentActionInput {
  @IsInt() @Min(1) expectedVersion!: number;
  @IsOptional() @IsString() @MaxLength(2000) completionNote?: string;
}
export class UpdateDevelopmentPlanInput {
  @IsInt() @Min(1) expectedVersion!: number;
  @IsIn(['COMPLETED', 'ARCHIVED']) status!: 'COMPLETED' | 'ARCHIVED';
}
export class CreateTalentNominationInput {
  @IsUUID('4') employeeId!: string;
  @IsUUID('4') targetPositionId!: string;
  @IsString() @MinLength(3) @MaxLength(2000) rationale!: string;
}
export class ReviewTalentNominationInput {
  @IsInt() @Min(1) expectedVersion!: number;
  @IsIn(['ACCEPTED', 'DECLINED']) status!: 'ACCEPTED' | 'DECLINED';
  @IsString() @MinLength(3) @MaxLength(2000) note!: string;
}
