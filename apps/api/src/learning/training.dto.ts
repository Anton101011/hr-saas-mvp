import { IsIn, IsInt, IsISO8601, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';

export class CreateTrainingCourseInput {
  @IsString() @MaxLength(200) title!: string;
  @IsOptional() @IsString() @MaxLength(4000) description?: string;
}
export class UpdateTrainingCourseInput {
  @IsInt() @Min(1) expectedVersion!: number;
  @IsIn(['PUBLISHED', 'ARCHIVED']) status!: 'PUBLISHED' | 'ARCHIVED';
}
export class CreateTrainingSessionInput {
  @IsISO8601() startsAt!: string;
  @IsISO8601() endsAt!: string;
  @IsOptional() @IsString() @MaxLength(200) location?: string;
  @IsOptional() @IsInt() @Min(1) @Max(5000) capacity?: number;
}
export class RecordTrainingAttendanceInput {
  @IsInt() @Min(1) expectedVersion!: number;
  @IsIn(['ATTENDED', 'ABSENT']) status!: 'ATTENDED' | 'ABSENT';
}
export class UpdateTrainingSessionInput {
  @IsInt() @Min(1) expectedVersion!: number;
  @IsIn(['COMPLETED', 'CANCELLED']) status!: 'COMPLETED' | 'CANCELLED';
}
export class TrainingFeedbackInput {
  @IsInt() @Min(1) @Max(5) rating!: number;
  @IsOptional() @IsString() @MaxLength(2000) comments?: string;
}
