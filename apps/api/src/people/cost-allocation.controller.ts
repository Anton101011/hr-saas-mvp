import { Controller, Get, Param, ParseUUIDPipe, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { AuthenticatedOnly, CurrentActor, RequirePermissions } from '../auth/auth.decorators';
import { ActorContext } from '../auth/auth.types';
import { CostAllocationService } from './cost-allocation.service';

@ApiTags('Cost allocation')
@Controller('v1')
export class CostAllocationController {
  constructor(private readonly allocations: CostAllocationService) {}

  @Get('organization/employees/:id/cost-allocations') @RequirePermissions('organization.read') @ApiOperation({ operationId: 'listEmployeeCostAllocations' })
  list(@CurrentActor() actor: ActorContext, @Param('id', new ParseUUIDPipe({ version: '4' })) id: string, @Query('asOf') asOf?: string) {
    return this.allocations.list(actor, id, asOf);
  }

  @Get('me/cost-allocations') @AuthenticatedOnly() @ApiOperation({ operationId: 'myCostAllocations' })
  self(@CurrentActor() actor: ActorContext) { return this.allocations.self(actor); }
}
