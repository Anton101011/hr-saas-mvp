import { Body, Controller, Get, Param, Post } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { AuthenticatedOnly, CurrentActor } from '../auth/auth.decorators';
import { ActorContext } from '../auth/auth.types';
import { CreateEmployeeChangeDto } from './employee-change.dto';
import { EmployeeChangeService } from './employee-change.service';

@ApiTags('Employee change requests')
@Controller('v1')
export class EmployeeChangeController {
  constructor(private readonly changes: EmployeeChangeService) {}

  @Post('employees/:employeeId/change-requests') @AuthenticatedOnly() @ApiOperation({ operationId: 'submitEmployeeChangeRequest' })
  create(@CurrentActor() actor: ActorContext, @Param('employeeId') employeeId: string, @Body() input: CreateEmployeeChangeDto) { return this.changes.create(actor, employeeId, input); }

  @Get('employee-change-requests') @AuthenticatedOnly() @ApiOperation({ operationId: 'listEmployeeChangeRequests' })
  list(@CurrentActor() actor: ActorContext) { return this.changes.list(actor); }
}
