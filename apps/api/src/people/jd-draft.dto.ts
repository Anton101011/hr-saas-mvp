import { IsInt, IsOptional, IsString, IsUUID, Matches, MaxLength, Min } from 'class-validator';
export class CreateJdDraftDto {
  @IsUUID('4') jdId!:string;
  @IsOptional() @IsString() @Matches(/^[a-z]{2}(?:-[A-Z]{2})?$/) language?:string;
  @IsString() @Matches(/\S/) @MaxLength(20000) content!:string;
  @IsString() @Matches(/\S/) @MaxLength(500) reason!:string;
}
export class UpdateJdDraftDto {
  @IsInt() @Min(1) expectedVersion!:number;
  @IsOptional() @IsString() @Matches(/^[a-z]{2}(?:-[A-Z]{2})?$/) language?:string;
  @IsString() @Matches(/\S/) @MaxLength(20000) content!:string;
  @IsString() @Matches(/\S/) @MaxLength(500) reason!:string;
}
export class RetireJdDraftDto {
  @IsInt() @Min(1) expectedVersion!:number;
  @IsString() @Matches(/\S/) @MaxLength(500) reason!:string;
}
