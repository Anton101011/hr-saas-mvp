import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsDateString, IsEnum, IsOptional, IsString, IsUUID, Matches, MaxLength, ValidateNested } from 'class-validator';
import { OrgUnitType } from '@northstar/database';
export class DepartmentImportRowDto {
  @IsOptional() @IsUUID('4') legalEntityId?: string | null;
  @IsOptional() @IsUUID('4') operatingUnitId?: string | null;
  @IsString() @Matches(/\S/) @MaxLength(120) code!: string;
  @IsString() @Matches(/\S/) @MaxLength(120) name!: string;
  @IsEnum(OrgUnitType) type!: OrgUnitType;
  @IsOptional() @IsString() @Matches(/\S/) @MaxLength(120) parentCode?: string;
  @IsOptional() @IsString() @Matches(/\S/) @MaxLength(120) costCenterCode?: string;
  @IsOptional() @IsDateString({strict:true}) @Matches(/T.*(?:Z|[+-]\d{2}:\d{2})$/) effectiveAt?: string;
}
export class DepartmentCreateDto {
  @IsOptional() @IsUUID('4') legalEntityId?: string | null;
  @IsOptional() @IsUUID('4') operatingUnitId?: string | null;
  @IsOptional() @IsString() @Matches(/\S/) @MaxLength(120) code?: string;
  @IsString() @Matches(/\S/) @MaxLength(120) name!: string;
  @IsEnum(OrgUnitType) type!: OrgUnitType;
  @IsOptional() @IsUUID('4') parentId?: string;
  @IsOptional() @IsUUID('4') costCenterId?: string;
  @IsOptional() @IsUUID('4') primaryPositionId?: string;
  @IsOptional() @IsUUID('4') actingPositionId?: string;
  @IsOptional() @IsDateString({strict:true}) @Matches(/T.*(?:Z|[+-]\d{2}:\d{2})$/) actingValidTo?: string;
  @IsOptional() @IsDateString({strict:true}) @Matches(/T.*(?:Z|[+-]\d{2}:\d{2})$/) effectiveAt?: string;
  @IsString() @Matches(/\S/) @MaxLength(500) reason!: string;
}
export class DepartmentImportDto {
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(200) @ValidateNested({each:true}) @Type(()=>DepartmentImportRowDto) rows!: DepartmentImportRowDto[];
  @IsString() @Matches(/\S/) @MaxLength(500) reason!: string;
}
