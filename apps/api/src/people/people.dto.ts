import { IsBoolean, IsDateString, IsEmail, IsIn, IsInt, IsNumber, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min, MinLength } from 'class-validator';

export class CreateOrgUnitDto {
  @IsOptional() @IsUUID('4') legalEntityId?: string | null;
  @IsOptional() @IsUUID('4') operatingUnitId?: string | null;
  @IsOptional() @IsDateString({ strict: true }) @Matches(/T.*(?:Z|[+-]\d{2}:\d{2})$/) effectiveAt?: string;
  @IsOptional()
  @IsUUID('4')
  parentId?: string;

  @IsIn(['GROUP', 'COMPANY', 'BUSINESS_UNIT', 'BUSINESS_DIVISION', 'DEPARTMENT', 'TEAM', 'OTHER'])
  type!: 'GROUP' | 'COMPANY' | 'BUSINESS_UNIT' | 'BUSINESS_DIVISION' | 'DEPARTMENT' | 'TEAM' | 'OTHER';

  @IsString()
  @MinLength(1)
  @MaxLength(40)
  code!: string;

  @IsString()
  @MinLength(1)
  @MaxLength(120)
  name!: string;
}

export class CreateEmployeeDto {
  @IsOptional() @IsNumber({ maxDecimalPlaces: 3 }) @Min(0.001) @Max(1)
  workloadFte?: number;
  @IsOptional() @IsInt() @Min(0) @Max(1)
  hcUnits?: number;
  @IsString()
  @MinLength(1)
  @MaxLength(40)
  employeeNo!: string;

  @IsString()
  @MinLength(1)
  @MaxLength(160)
  fullName!: string;

  @IsOptional()
  @IsEmail()
  email?: string;

  @IsOptional()
  @IsString()
  phone?: string;

  @IsUUID('4')
  orgUnitId!: string;

  @IsUUID('4')
  positionId!: string;

  @IsOptional()
  @IsUUID('4')
  supervisorUserId?: string;

  @IsOptional()
  @IsDateString({ strict: true })
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  hireDate?: string;
}

export class CreatePositionDto {
  @IsOptional() @IsDateString({ strict: true }) @Matches(/T.*(?:Z|[+-]\d{2}:\d{2})$/) effectiveAt?: string;
  @IsOptional() @IsInt() @Min(0) @Max(1000)
  approvedHc?: number;
  @IsOptional() @IsUUID('4')
  jobId?: string;

  @IsOptional() @IsUUID('4')
  gradeId?: string;

  @IsOptional() @IsInt() @Min(0) @Max(1000)
  maxOccupants?: number;

  @IsOptional() @IsNumber({ maxDecimalPlaces: 3 }) @Min(0) @Max(1000)
  approvedFte?: number;

  @IsOptional() @IsBoolean()
  allowMultipleHolders?: boolean;

  @IsUUID('4')
  orgUnitId!: string;

  @IsString()
  @MinLength(1)
  @MaxLength(40)
  code!: string;

  @IsString()
  @MinLength(1)
  @MaxLength(120)
  title!: string;
}

export class UpdatePositionDto {
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(40)
  code?: string;

  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  title?: string;

  @IsOptional()
  @IsBoolean()
  active?: boolean;
}
