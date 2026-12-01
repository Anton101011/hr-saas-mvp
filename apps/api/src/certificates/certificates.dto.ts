import { IsIn, IsInt, IsOptional, IsString, IsUUID, MaxLength, Min } from 'class-validator';

export class CertificateRequestInput {
  @IsIn(['EMPLOYMENT', 'PAYROLL']) type!: 'EMPLOYMENT' | 'PAYROLL';
  @IsOptional() @IsUUID('4') sourcePayslipId?: string;
}

export class CertificateReviewInput {
  @IsInt() @Min(1) expectedVersion!: number;
  @IsOptional() @IsString() @MaxLength(1000) note?: string;
}
