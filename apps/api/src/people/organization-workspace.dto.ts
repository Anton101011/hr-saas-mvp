import { IsBoolean, IsIn, IsOptional, IsString, IsUUID, Matches, MaxLength } from 'class-validator';
import { EffectivePeriodDto } from './employment.dto';
export class CostCenterInput {
  @IsString() @Matches(/\S/) @MaxLength(40) code!: string;
  @IsString() @Matches(/\S/) @MaxLength(120) name!: string;
}
export class OrgMetadataInput {
  @IsOptional() @IsUUID('4') costCenterId?: string | null;
}
export class CostCenterUpdate {
  @IsOptional() @IsString() @Matches(/\S/) @MaxLength(120) name?: string;
  @IsOptional() @IsBoolean() active?: boolean;
}
export class OrgLeaderInput extends EffectivePeriodDto {
  @IsUUID('4') employeeId!: string;
  @IsIn(['PRIMARY', 'ACTING']) kind!: 'PRIMARY' | 'ACTING';
}
