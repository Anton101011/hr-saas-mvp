import { Transform } from 'class-transformer';
import { IsEmail, IsInt, IsOptional, IsString, IsUUID, Matches, MaxLength, Min, MinLength } from 'class-validator';

export class ProvisionAccountInput {
  @Transform(({ value }) => typeof value === 'string' ? value.trim().toLowerCase() : value)
  @IsEmail() @MaxLength(254) email!: string;
}
export class LinkAccountInput {
  @IsUUID('4') userId!: string;
  @IsInt() @Min(1) expectedSessionVersion!: number;
}
export class ResetPasswordInput {
  @IsInt() @Min(1) expectedSessionVersion!: number;
  @IsString() @Matches(/\S/) @MaxLength(500) reason!: string;
}
export class ChangePasswordInput {
  @IsString() @MinLength(1) @MaxLength(256) currentPassword!: string;
  @IsString() @MinLength(9) @MaxLength(128) @Matches(/\S/) newPassword!: string;
}

export class EligibleAccountsQuery {
  @IsUUID('4') employeeId!: string;
  @IsOptional() @IsString() @MaxLength(100) search?: string;
}
