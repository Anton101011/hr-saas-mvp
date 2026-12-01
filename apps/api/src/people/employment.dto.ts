import { ArrayMinSize, ArrayUnique, IsArray, IsDateString, IsIn, IsInt, IsNumber, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min, MinLength } from 'class-validator';

export class CreateJobDto {
  @IsString() @Matches(/\S/) @MaxLength(40)
  code!: string;
  @IsString() @Matches(/\S/) @MaxLength(120)
  title!: string;
  @IsOptional() @IsString() @MaxLength(2000)
  description?: string;
}

export class EffectivePeriodDto {
  @IsDateString({ strict: true }) @Matches(/T.*(?:Z|[+-]\d{2}:\d{2})$/)
  validFrom!: string;
  @IsOptional() @IsDateString({ strict: true }) @Matches(/T.*(?:Z|[+-]\d{2}:\d{2})$/)
  validTo?: string | null;
  @IsString() @MinLength(3) @Matches(/\S/) @MaxLength(500)
  reason!: string;
}

export class CreateAssignmentDto extends EffectivePeriodDto {
  @IsOptional() @IsNumber({ maxDecimalPlaces: 3 }) @Min(0.001) @Max(1)
  workloadFte?: number;
  @IsOptional() @IsInt() @Min(0) @Max(1)
  hcUnits?: number;
  @IsUUID('4')
  positionId!: string;
  @IsIn(['PRIMARY', 'SECONDARY'])
  kind!: 'PRIMARY' | 'SECONDARY';
}

export class CreatePositionRoleMappingDto extends EffectivePeriodDto {
  @IsOptional() @IsArray() @ArrayMinSize(1) @ArrayUnique() @IsIn(['PRIMARY', 'SECONDARY'], { each: true })
  assignmentKinds?: ('PRIMARY' | 'SECONDARY')[];
  @IsUUID('4')
  roleId!: string;
}

export class TransferEmployeeDto {
  @IsUUID('4')
  targetPositionId!: string;
  @IsOptional() @IsNumber({ maxDecimalPlaces: 3 }) @Min(0.001) @Max(1)
  workloadFte?: number;
  @IsOptional() @IsInt() @Min(0) @Max(1)
  hcUnits?: number;
  @IsString() @Matches(/\S/) @MinLength(3) @MaxLength(500)
  reason!: string;
}
