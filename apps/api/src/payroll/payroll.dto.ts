import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsIn, IsInt, IsOptional, IsString, Matches, MaxLength, Min, ValidateNested } from 'class-validator';

export class PayrollLineInput {
  @IsString() @Matches(/\S/) @MaxLength(120) itemName!: string;
  @IsString() @MaxLength(32) amount!: string;
}
export class PayrollRowInput {
  @IsString() @Matches(/\S/) @MaxLength(100) employeeNo!: string;
  @IsString() @MaxLength(32) netAmount!: string;
  @IsArray() @ArrayMaxSize(30) @ValidateNested({ each: true }) @Type(() => PayrollLineInput) lines: PayrollLineInput[] = [];
}
export class PayrollImportInput {
  @IsString() @Matches(/^\d{4}-(0[1-9]|1[0-2])$/) period!: string;
  @IsString() @Matches(/^[A-Z]{3}$/) currency!: string;
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(500) @ValidateNested({ each: true }) @Type(() => PayrollRowInput) rows!: PayrollRowInput[];
}
export class PayrollPageQuery {
  @IsOptional() @IsString() page?: string;
  @IsOptional() @IsString() pageSize?: string;
}
export class PayrollBatchQuery extends PayrollPageQuery {
  @IsOptional() @IsIn(['DRAFT', 'IMPORTED', 'PUBLISHED', 'CANCELLED']) status?: 'DRAFT' | 'IMPORTED' | 'PUBLISHED' | 'CANCELLED';
}
export class PayrollPublishInput {
  @IsInt() @Min(1) expectedVersion!: number;
}
