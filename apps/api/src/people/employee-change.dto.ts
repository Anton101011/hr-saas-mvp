import { IsIn, IsInt, IsNumber, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min, MinLength, ValidateIf } from 'class-validator';
import { EmployeeChangeRequest } from '../platform/employee-change-execution.service';

export class CreateEmployeeChangeDto implements EmployeeChangeRequest {
  @IsIn(['TRANSFER', 'SEPARATION']) type!: 'TRANSFER' | 'SEPARATION';
  @ValidateIf(input => input.type === 'TRANSFER') @IsUUID('4') targetPositionId?: string;
  @IsOptional() @IsNumber({ maxDecimalPlaces: 3 }) @Min(0.001) @Max(1) workloadFte?: number;
  @IsOptional() @IsInt() @Min(0) @Max(1) hcUnits?: number;
  @ValidateIf(input => input.type === 'SEPARATION') @IsIn(['VOLUNTARY', 'INVOLUNTARY', 'OTHER']) separationType?: 'VOLUNTARY' | 'INVOLUNTARY' | 'OTHER';
  @IsString() @Matches(/\S/) @MinLength(3) @MaxLength(500) reason!: string;
}
