import { IsEmail, IsOptional, IsString, Matches, MaxLength, MinLength } from 'class-validator';
export class LoginDto {
  @IsOptional() @IsString() @MinLength(2) @MaxLength(80)
  tenantSlug?: string;
  @IsOptional() @IsEmail() @MaxLength(254)
  email?: string;
  @IsOptional() @IsString() @Matches(/\S/) @MaxLength(254)
  account?: string;
  @IsString() @MinLength(8) @MaxLength(256)
  password!: string;
}
