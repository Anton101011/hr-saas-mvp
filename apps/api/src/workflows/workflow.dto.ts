import { BusinessType, TaskStatus, WorkflowStatus } from '@northstar/database';
import { Type } from 'class-transformer';
import { ArrayMinSize, ArrayMaxSize, Matches, IsArray, IsBoolean, IsEnum, IsIn, IsInt, IsOptional, IsString, IsUUID, MaxLength, Min, ValidateNested } from 'class-validator';

export class WorkflowStepInput {
  @IsOptional() @IsBoolean() approverOrgLeader?: boolean;
  @IsOptional() @IsString() @Matches(/\S/) @MaxLength(80) name?: string;
  @Type(() => Number)
  @IsInt()
  @Min(1)
  stepOrder!: number;

  @IsOptional()
  @IsUUID('4')
  approverRoleId?: string;

  @IsOptional()
  @IsUUID('4')
  approverUserId?: string;
}

export class WorkflowTemplateInput {
  @IsOptional() @IsInt() @Min(0) expectedVersion?: number;
  @IsEnum(BusinessType)
  businessType!: BusinessType;

  @IsString()
  @MaxLength(120)
  @Matches(/\S/)
  name!: string;

  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(20)
  @ValidateNested({ each: true })
  @Type(() => WorkflowStepInput)
  steps!: WorkflowStepInput[];

  @IsOptional() @IsArray() @ArrayMaxSize(50) @IsUUID('4', { each: true })
  ccUserIds?: string[];

  @IsOptional() @IsArray() @ArrayMaxSize(10) @IsUUID('4', { each: true })
  ccRoleIds?: string[];

  @IsOptional() @IsBoolean() ccSupervisor?: boolean;
}

export class WorkflowDecisionInput {
  @IsIn(['APPROVED', 'REJECTED'])
  decision!: 'APPROVED' | 'REJECTED';

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  comment?: string;
}

export class WorkflowInstanceQuery {
  @IsOptional()
  @IsEnum(WorkflowStatus)
  status?: WorkflowStatus;

  @IsOptional()
  @IsEnum(BusinessType)
  businessType?: BusinessType;
}

export class WorkflowTaskQuery {
  @IsOptional()
  @IsEnum(TaskStatus)
  status?: TaskStatus;
}

export class WorkflowTemplateQuery {
  @IsOptional()
  @IsEnum(BusinessType)
  businessType?: BusinessType;
}
