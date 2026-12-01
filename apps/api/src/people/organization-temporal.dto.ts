import { IsDateString, IsIn, IsInt, IsObject, IsOptional, IsString, IsUUID, Matches, MaxLength, Min } from 'class-validator';
export class OrganizationChangeInput {
  @IsIn(['ORG','POSITION','ORG_CAPACITY','ORG_IDENTITY','COST_ALLOCATION']) kind!: 'ORG'|'POSITION'|'ORG_CAPACITY'|'ORG_IDENTITY'|'COST_ALLOCATION';
  @IsUUID('4') resourceId!: string;
  @IsOptional() @IsDateString({strict:true}) @Matches(/T.*(?:Z|[+-]\d{2}:\d{2})$/) effectiveAt?: string;
  @IsString() @Matches(/\S/) @MaxLength(500) reason!: string;
  @IsObject() payload!: Record<string,unknown>;
  @IsOptional() @IsInt() @Min(1) expectedVersion?: number;
}
export class OrganizationDecisionInput {
  @IsInt() @Min(1) expectedVersion!: number;
  @IsOptional() @IsString() @MaxLength(500) note?: string;
}
