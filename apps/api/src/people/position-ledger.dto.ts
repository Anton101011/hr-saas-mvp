import { IsBoolean, IsDateString, IsIn, IsInt, IsNumber, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min, MinLength } from 'class-validator';
import { EffectivePeriodDto } from './employment.dto';

export class PublishDefinitionDto {
  @IsOptional() @IsDateString({ strict: true }) @Matches(/T.*(?:Z|[+-]\d{2}:\d{2})$/)
  effectiveAt?: string;
  @IsString() @Matches(/\S/) @MinLength(3) @MaxLength(500)
  reason!: string;
}
export class JobVersionDto extends PublishDefinitionDto {
  @IsOptional() @IsUUID('4') familyId?: string;
  @IsOptional() @IsUUID('4') categoryId?: string;
  @IsOptional() @IsUUID('4') sequenceId?: string;
  @IsString() @Matches(/\S/) @MaxLength(120)
  title!: string;
  @IsOptional() @IsString() @MaxLength(2000)
  description?: string;
  @IsOptional() @IsBoolean()
  active?: boolean;
}
export class PositionVersionDto extends PublishDefinitionDto {
  @IsOptional() @IsUUID('4') orgUnitId?: string;
  @IsOptional() @IsUUID('4') jobId?: string;
  @IsOptional() @IsUUID('4') gradeId?: string;
  @IsOptional() @IsUUID('4') costCenterId?: string;
  @IsOptional() @IsString() @Matches(/\S/) @MaxLength(120)
  title?: string;
  @IsOptional() @IsBoolean()
  active?: boolean;
  @IsOptional() @IsBoolean()
  allowMultipleHolders?: boolean;
}
export class PositionCapacityDto extends PublishDefinitionDto {
  @IsInt() @Min(0) @Max(10000)
  approvedHc!: number;
  @IsNumber({ maxDecimalPlaces: 3 }) @Min(0) @Max(10000)
  approvedFte!: number;
}
export class ReportingRelationDto extends EffectivePeriodDto {
  @IsUUID('4')
  targetPositionId!: string;
  @IsIn(['SOLID', 'DOTTED', 'PROJECT'])
  type!: 'SOLID' | 'DOTTED' | 'PROJECT';
  @IsOptional() @IsString() @MaxLength(120)
  contextLabel?: string;
}
export class ReportingOverrideDto extends ReportingRelationDto {
  @IsIn(['ADD', 'REPLACE'])
  mode!: 'ADD' | 'REPLACE';
}
