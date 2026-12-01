import { Type } from 'class-transformer';
import { DataScope } from '@northstar/database';
import { ArrayUnique, IsArray, IsBoolean, IsEnum, IsIn, IsInt, Max, Min, IsOptional, IsString, IsUUID, MaxLength, MinLength, Matches, ValidateNested } from 'class-validator';

export class RoleFieldPolicyDto {
  @IsIn(['employee']) resource: 'employee' = 'employee';
  @IsIn(['email', 'phone']) field!: 'email' | 'phone';
  @IsIn(['HIDDEN', 'MASKED', 'FULL']) readMode!: 'HIDDEN' | 'MASKED' | 'FULL';
  @IsBoolean() editable!: boolean;
}

export class CreateRoleDto {
  @IsOptional() @IsArray() @ValidateNested({ each: true }) @Type(() => RoleFieldPolicyDto)
  fieldPolicies?: RoleFieldPolicyDto[];
  @IsString()
  @MinLength(2)
  @MaxLength(80)
  code!: string;

  @IsString()
  @MinLength(1)
  @Matches(/\S/)
  @MaxLength(120)
  name!: string;

  @IsEnum(DataScope)
  dataScope!: DataScope;

  @IsArray()
  @ArrayUnique()
  @IsString({ each: true })
  permissionCodes!: string[];

  @IsOptional()
  @IsArray()
  @ArrayUnique()
  @IsUUID('4', { each: true })
  orgUnitIds?: string[];
}

export class AssignRolesDto {
  @IsOptional() @IsInt() @Min(1) expectedVersion?: number;
  @IsArray()
  @ArrayUnique()
  @IsUUID('4', { each: true })
  roleIds!: string[];
}

export class AccountLookupQuery {
  @IsOptional() @IsString() @MaxLength(80) q?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) page: number = 1;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100) pageSize: number = 50;
}

export class UpdateRoleDto {
  @IsOptional() @IsArray() @ValidateNested({ each: true }) @Type(() => RoleFieldPolicyDto)
  fieldPolicies?: RoleFieldPolicyDto[];
  @IsString() @Matches(/\S/) @MaxLength(120) name!: string;
  @IsEnum(DataScope) dataScope!: DataScope;
  @IsArray() @ArrayUnique() @IsString({ each: true }) permissionCodes!: string[];
  @IsOptional() @IsArray() @ArrayUnique() @IsUUID('4', { each: true }) orgUnitIds?: string[];
  @IsInt() @Min(1) expectedVersion!: number;
}
export class DeleteRoleDto { @IsInt() @Min(1) expectedVersion!: number; }

export class RoleStateDto {
  @IsBoolean() active!: boolean;
  @IsInt() @Min(1) expectedVersion!: number;
  @IsString() @MinLength(1) @MaxLength(128) impactToken!: string;
  @IsString() @Matches(/\S/) @MaxLength(500) reason!: string;
}
