import { IsIn, IsInt, IsOptional, IsString, IsUUID, MaxLength, Min } from 'class-validator';
import { PayrollPageQuery } from './payroll.dto';

const statuses = ['PENDING', 'APPROVED', 'REJECTED', 'CANCELLED'] as const;

export class SalaryChangeQuery extends PayrollPageQuery {
  @IsOptional() @IsUUID('4') employeeId?: string;
  @IsOptional() @IsIn(statuses) status?: typeof statuses[number];
}

export class SalaryChangeEmployeeQuery {
  @IsOptional() @IsString() @MaxLength(100) search?: string;
}

export class SalaryChangeInput {
  @IsUUID('4') employeeId!: string;
  @IsString() oldAmount!: string;
  @IsString() newAmount!: string;
  @IsString() currency!: string;
  @IsString() effectiveOn!: string;
  @IsString() @MaxLength(1000) reason!: string;
}

export class SalaryChangeWithdrawInput {
  @IsInt() @Min(1) expectedVersion!: number;
}
