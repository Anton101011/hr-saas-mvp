import { Body, Controller, Get, HttpCode, Param, Post, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { AuthenticatedOnly, CurrentActor, RequirePermissions } from '../auth/auth.decorators';
import { ActorContext } from '../auth/auth.types';
import { CreateAssignmentDto, CreateJobDto, CreatePositionRoleMappingDto, TransferEmployeeDto } from './employment.dto';
import { EmploymentService } from './employment.service';
import { parseSnapshotTime } from '../platform/position-ledger.service';

@ApiTags('Employment and position templates')
@Controller('v1')
export class EmploymentController {
  constructor(private readonly employment: EmploymentService) {}

  @Get('jobs') @RequirePermissions('organization.read') @ApiOperation({ operationId: 'listJobs' })
  listJobs(@CurrentActor() actor: ActorContext,@Query('asOf') asOf?:string) { return this.employment.listJobs(actor,parseSnapshotTime(asOf)); }

  @Post('jobs') @RequirePermissions('organization.create') @ApiOperation({ operationId: 'createJob' })
  createJob(@CurrentActor() actor: ActorContext, @Body() input: CreateJobDto) { return this.employment.createJob(actor, input); }

  @Get('me/employment') @AuthenticatedOnly() @ApiOperation({ operationId: 'getMyEmployment' })
  self(@CurrentActor() actor: ActorContext, @Query('asOf') asOf?: string) { return this.employment.selfEmployment(actor, asOf ? parseSnapshotTime(asOf) : undefined); }

  @Post('employees/:employeeId/confirm-arrival') @HttpCode(200) @RequirePermissions('employees.update') @ApiOperation({ operationId: 'confirmEmployeeArrival' })
  confirmArrival(@CurrentActor() actor: ActorContext, @Param('employeeId') id: string) { return this.employment.confirmArrival(actor, id); }

  @Post('employees/:employeeId/transfers') @HttpCode(200) @RequirePermissions('employees.transfer') @ApiOperation({ operationId: 'transferEmployeeImmediately' })
  transfer(@CurrentActor() actor: ActorContext, @Param('employeeId') id: string, @Body() input: TransferEmployeeDto) { return this.employment.transfer(actor, id, input); }

  @Get('employees/:employeeId/assignments') @RequirePermissions('employees.update') @ApiOperation({ operationId: 'listEmploymentAssignments' })
  listAssignments(@CurrentActor() actor: ActorContext, @Param('employeeId') id: string) { return this.employment.listAssignments(actor, id); }

  @Post('employees/:employeeId/assignments') @RequirePermissions('employees.update') @ApiOperation({ operationId: 'createEmploymentAssignment' })
  createAssignment(@CurrentActor() actor: ActorContext, @Param('employeeId') id: string, @Body() input: CreateAssignmentDto) { return this.employment.createAssignment(actor, id, input); }

  @Post('employment-assignments/:assignmentId/end') @HttpCode(200) @RequirePermissions('employees.update') @ApiOperation({ operationId: 'endEmploymentAssignment' })
  endAssignment(@CurrentActor() actor: ActorContext, @Param('assignmentId') id: string) { return this.employment.endSource(actor, 'assignment', id); }

  @Get('positions/:positionId/role-mappings') @RequirePermissions('rbac.position_templates.manage') @ApiOperation({ operationId: 'listPositionRoleMappings' })
  listMappings(@CurrentActor() actor: ActorContext, @Param('positionId') id: string) { return this.employment.listPositionRoles(actor, id); }

  @Post('positions/:positionId/role-mappings') @RequirePermissions('rbac.position_templates.manage') @ApiOperation({ operationId: 'createPositionRoleMapping' })
  createMapping(@CurrentActor() actor: ActorContext, @Param('positionId') id: string, @Body() input: CreatePositionRoleMappingDto) { return this.employment.createPositionRole(actor, id, input); }

  @Post('position-role-mappings/:mappingId/end') @HttpCode(200) @RequirePermissions('rbac.position_templates.manage') @ApiOperation({ operationId: 'endPositionRoleMapping' })
  endMapping(@CurrentActor() actor: ActorContext, @Param('mappingId') id: string) { return this.employment.endSource(actor, 'mapping', id); }
}
