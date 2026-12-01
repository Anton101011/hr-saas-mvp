import { Transform } from 'class-transformer';
import { IsEmail, IsIn, IsInt, IsOptional, IsString, Matches, MaxLength, Min } from 'class-validator';
export class BlacklistQuery {
  @IsOptional() @IsString() page?: string;
  @IsOptional() @IsString() pageSize?: string;
  @IsOptional() @IsIn(['ACTIVE', 'REVOKED']) status?: 'ACTIVE' | 'REVOKED';
  @IsOptional() @IsString() @MaxLength(100) search?: string;
}
export class CreateBlacklistInput {
  @Transform(({ value }) => typeof value === 'string' ? value.trim() : value)
  @IsString() @Matches(/\S/) @MaxLength(120) fullName!: string;
  @IsOptional() @IsString() @MaxLength(64) phone?: string | null;
  @Transform(({ value }) => typeof value === 'string' ? value.trim() : value)
  @IsOptional() @IsEmail() @MaxLength(254) email?: string | null;
  @IsIn(['CANDIDATE', 'FORMER_EMPLOYEE', 'OTHER']) subjectType!: 'CANDIDATE' | 'FORMER_EMPLOYEE' | 'OTHER';
  @Transform(({ value }) => typeof value === 'string' ? value.trim() : value)
  @IsString() @Matches(/\S/) @MaxLength(1000) reason!: string;
  @IsOptional() @IsString() expiresOn?: string | null;
}
export class RevokeBlacklistInput {
  @IsInt() @Min(1) expectedVersion!: number;
}
