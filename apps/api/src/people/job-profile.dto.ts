import { Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsBoolean, IsDateString, IsIn, IsInt, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min, ValidateNested } from 'class-validator';
export class ProfileRequirementDto {
  @IsUUID('4') competencyId!:string;
  @IsInt() @Min(1) @Max(100) targetLevel!:number;
  @IsInt() @Min(1) @Max(100) weight!:number;
  @IsOptional() @IsBoolean() required?:boolean;
}
export class JobProfileContentDto {
  @IsString() @Matches(/\S/) @MaxLength(120) name!:string;
  @IsOptional() @IsUUID('4') jobId?:string|null;
  @IsString() @Matches(/\S/) @MaxLength(120) title!:string;
  @IsString() @Matches(/\S/) @MaxLength(4000) responsibilities!:string;
  @IsString() @Matches(/\S/) @MaxLength(4000) qualifications!:string;
  @IsOptional() @IsUUID('4') jdVersionId?:string|null;
  @IsArray() @ArrayMaxSize(100) @ValidateNested({each:true}) @Type(()=>ProfileRequirementDto) requirements!:ProfileRequirementDto[];
  @IsString() @Matches(/\S/) @MaxLength(500) reason!:string;
}
export class CreateJobProfileDto extends JobProfileContentDto {
  @IsString() @Matches(/\S/) @MaxLength(40) code!:string;
}
export class UpdateJobProfileDto extends JobProfileContentDto {
  @IsInt() @Min(1) expectedVersion!:number;
}
export class JobStandardVersionDto { @IsInt() @Min(1) expectedVersion!:number; }
export class JobStandardDecisionDto extends JobStandardVersionDto {
  @IsIn(['APPROVED','REJECTED']) decision!:'APPROVED'|'REJECTED';
  @IsOptional() @IsString() @MaxLength(500) note?:string;
}
export class BindJobProfileDto {
  @IsUUID('4') profileVersionId!:string;
  @IsDateString({strict:true}) @Matches(/T.*(?:Z|[+-]\d{2}:\d{2})$/) validFrom!:string;
  @IsOptional() @IsDateString({strict:true}) @Matches(/T.*(?:Z|[+-]\d{2}:\d{2})$/) validTo?:string;
  @IsString() @Matches(/\S/) @MaxLength(500) reason!:string;
}
