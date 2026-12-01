import { IsBoolean, IsDateString, IsInt, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min, MinLength } from 'class-validator';
export class CreateCompetencyDto {
  @IsString() @Matches(/\S/) @MaxLength(40) code!:string;
  @IsString() @Matches(/\S/) @MaxLength(120) name!:string;
  @IsOptional() @IsString() @MaxLength(4000) description?:string;
  @IsOptional() @IsInt() @Min(1) @Max(100) maxLevel?:number;
}
export class UpdateCompetencyDto {
  @IsOptional() @IsString() @Matches(/\S/) @MaxLength(120) name?:string;
  @IsOptional() @IsString() @MaxLength(4000) description?:string;
  @IsOptional() @IsInt() @Min(1) @Max(100) maxLevel?:number;
  @IsOptional() @IsBoolean() active?:boolean;
}
export class CreateCompetencyAssessmentDto {
  @IsUUID('4') competencyId!:string;
  @IsInt() @Min(1) @Max(100) level!:number;
  @IsString() @MinLength(3) @MaxLength(2000) evidence!:string;
  @IsOptional() @IsDateString({strict:true}) @Matches(/T.*(?:Z|[+-]\d{2}:\d{2})$/) assessedAt?:string;
  @IsOptional() @IsDateString({strict:true}) @Matches(/T.*(?:Z|[+-]\d{2}:\d{2})$/) validUntil?:string;
}
