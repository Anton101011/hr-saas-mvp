import { IsArray, IsDateString, IsInt, IsOptional, IsString, Matches, MaxLength, Min } from 'class-validator';
export class OrganizationPlanInput {
  @IsString() @Matches(/\S/) @MaxLength(120) name!: string;
  @IsString() @Matches(/\S/) @MaxLength(500) reason!: string;
  @IsOptional() @IsDateString({strict:true}) @Matches(/T.*(?:Z|[+-]\d{2}:\d{2})$/) effectiveAt?: string;
  @IsArray() operations!: unknown[];
  @IsOptional() @IsInt() @Min(1) expectedVersion?: number;
}
export class OrganizationPlanDecisionInput {
  @IsInt() @Min(1) expectedVersion!: number;
  @IsOptional() @IsString() @MaxLength(500) note?: string;
}
