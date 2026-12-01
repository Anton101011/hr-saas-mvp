import { Transform } from 'class-transformer';
import { IsIn, IsInt, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min, MinLength } from 'class-validator';

export class LearningPageQuery {
  @IsOptional() @IsString() page?: string;
  @IsOptional() @IsString() pageSize?: string;
}
export class LearningListQuery extends LearningPageQuery {
  @IsOptional() @IsIn(['ASSIGNED', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED']) status?: string;
  @IsOptional() @IsUUID('4') employeeId?: string;
}
export class LearningEmployeeQuery {
  @IsOptional() @IsString() @MaxLength(100) search?: string;
}
export class AssignLearningInput {
  @IsUUID('4') employeeId!: string;
  @Transform(({ value }) => typeof value === 'string' ? value.trim() : value)
  @IsString() @MinLength(1) @MaxLength(200) title!: string;
  @IsOptional() @IsString() @MaxLength(2000) summary?: string | null;
  @IsOptional() @IsString() @Matches(/^\d{4}-\d{2}-\d{2}$/) dueDate?: string | null;
  @IsOptional() @IsInt() @Min(1) @Max(100000) estimatedMinutes?: number | null;
}
export class UpdateLearningInput {
  @IsInt() @Min(1) expectedVersion!: number;
  @IsIn(['IN_PROGRESS', 'COMPLETED']) status!: 'IN_PROGRESS' | 'COMPLETED';
}
export class CancelLearningInput {
  @IsInt() @Min(1) expectedVersion!: number;
}
