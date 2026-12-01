import { Transform } from 'class-transformer';
import { IsIn, IsInt, IsOptional, IsString, Matches, MaxLength, Min, MinLength } from 'class-validator';

export class ServicesPageQuery {
  @IsOptional() @IsString() page?: string;
  @IsOptional() @IsString() pageSize?: string;
}
export class ServicesListQuery extends ServicesPageQuery {
  @IsOptional() @IsIn(['mine', 'queue']) scope?: string;
  @IsOptional() @IsIn(['OPEN', 'IN_PROGRESS', 'WAITING_EMPLOYEE', 'RESOLVED', 'CLOSED']) status?: string;
}
export class CreateServiceInput {
  @IsIn(['PEOPLE', 'PAYROLL', 'ATTENDANCE', 'BENEFITS', 'OTHER']) category!: string;
  @Transform(({ value }) => typeof value === 'string' ? value.trim() : value)
  @IsString() @MinLength(1) @MaxLength(200) subject!: string;
  @IsString() @Matches(/\S/) @MinLength(1) @MaxLength(4000) body!: string;
}
export class ServiceVersionInput {
  @IsInt() @Min(1) expectedVersion!: number;
}
export class ServiceMessageInput extends ServiceVersionInput {
  @IsString() @Matches(/\S/) @MinLength(1) @MaxLength(4000) body!: string;
}
export class ServiceStatusInput extends ServiceVersionInput {
  @IsIn(['IN_PROGRESS', 'WAITING_EMPLOYEE', 'RESOLVED', 'CLOSED']) status!: 'IN_PROGRESS' | 'WAITING_EMPLOYEE' | 'RESOLVED' | 'CLOSED';
}
