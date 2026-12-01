import { IsBoolean, IsDateString, IsIn, IsInt, IsNumber, IsOptional, IsString, IsUUID, Matches, MaxLength, Min } from 'class-validator';
import { EffectivePeriodDto } from './employment.dto';

export class CatalogCreateDto {
  @IsOptional() @IsString() @Matches(/\S/) @MaxLength(40) code?: string;
  @IsOptional() @IsString() @Matches(/\S/) @MaxLength(120) name?: string;
  @IsOptional() @IsUUID('4') familyId?: string;
  @IsOptional() @IsUUID('4') sequenceId?: string;
  @IsOptional() @IsInt() @Min(0) rank?: number;
  @IsOptional() @IsIn(['PROJECT', 'COMMITTEE', 'OTHER']) type?: 'PROJECT' | 'COMMITTEE' | 'OTHER';
  @IsOptional() @IsUUID('4') gradeId?: string;
  @IsOptional() @IsString() @Matches(/^[A-Z]{3}$/) currency?: string;
  @IsOptional() @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) minAmount?: number;
  @IsOptional() @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) maxAmount?: number;
  @IsOptional() @IsDateString({ strict: true }) @Matches(/T.*(?:Z|[+-]\d{2}:\d{2})$/) validFrom?: string;
  @IsOptional() @IsDateString({ strict: true }) @Matches(/T.*(?:Z|[+-]\d{2}:\d{2})$/) validTo?: string;
  @IsOptional() @IsString() @Matches(/\S/) @MaxLength(500) reason?: string;
}
export class CatalogUpdateDto {
  @IsOptional() @IsString() @Matches(/\S/) @MaxLength(120) name?: string;
  @IsOptional() @IsBoolean() active?: boolean;
  @IsOptional() @IsUUID('4') familyId?: string;
  @IsOptional() @IsUUID('4') sequenceId?: string;
  @IsOptional() @IsInt() @Min(0) rank?: number;
}
export class PublishJDDto {
  @IsString() @Matches(/\S/) @MaxLength(50000) content!: string;
}
export class AssignJDDto extends EffectivePeriodDto {
  @IsUUID('4') jdVersionId!: string;
}
export class LeaderBindingDto extends EffectivePeriodDto {
  @IsUUID('4') positionId!: string;
  @IsIn(['PRIMARY', 'DEPUTY', 'ACTING']) kind!: 'PRIMARY' | 'DEPUTY' | 'ACTING';
  @IsIn(['PRIMARY_HOLDER', 'ANY_ONE']) selection!: 'PRIMARY_HOLDER' | 'ANY_ONE';
}
export class VirtualMemberDto extends EffectivePeriodDto {
  @IsUUID('4') employeeId!: string;
  @IsString() @Matches(/\S/) @MaxLength(120) memberRole!: string;
}
