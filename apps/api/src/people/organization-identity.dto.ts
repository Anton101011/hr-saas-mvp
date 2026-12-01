import { IsDateString, IsIn, IsOptional, IsString, Matches, MaxLength } from 'class-validator';
export class OrganizationIdentityQuery {
  @IsOptional() @IsIn(['LEGAL_ENTITY', 'OPERATING_UNIT']) kind?: 'LEGAL_ENTITY' | 'OPERATING_UNIT';
  @IsOptional() @IsDateString({ strict: true }) @Matches(/T.*(?:Z|[+-]\d{2}:\d{2})$/) asOf?: string;
  @IsOptional() @IsDateString({ strict: true }) @Matches(/T.*(?:Z|[+-]\d{2}:\d{2})$/) knownAt?: string;
}
export class CreateOrganizationIdentityDto {
  @IsIn(['LEGAL_ENTITY', 'OPERATING_UNIT']) kind!: 'LEGAL_ENTITY' | 'OPERATING_UNIT';
  @IsString() @Matches(/\S/) @MaxLength(40) code!: string;
  @IsString() @Matches(/\S/) @MaxLength(120) name!: string;
  @IsString() @Matches(/\S/) @MaxLength(500) reason!: string;
}
