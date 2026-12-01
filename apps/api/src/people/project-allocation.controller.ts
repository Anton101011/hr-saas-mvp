import { Body, Controller, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { CurrentActor, RequirePermissions } from '../auth/auth.decorators';
import { ActorContext } from '../auth/auth.types';
import { ProjectAllocationDto } from './project-allocation.dto';
import { ProjectAllocationService } from './project-allocation.service';

@ApiTags('Project allocation')
@Controller('v1/organization/virtual-memberships')
export class ProjectAllocationController {
  constructor(private readonly allocations: ProjectAllocationService) {}
  @Post(':id/allocation') @RequirePermissions('organization.update')
  update(@CurrentActor() actor: ActorContext, @Param('id', new ParseUUIDPipe({ version: '4' })) id: string, @Body() input: ProjectAllocationDto) {
    return this.allocations.update(actor, id, input);
  }
}
