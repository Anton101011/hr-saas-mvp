import { Controller, Get } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { AuthenticatedOnly, CurrentActor } from '../auth/auth.decorators';
import { ActorContext } from '../auth/auth.types';
import { MyVirtualOrganizationsService } from './my-virtual-organizations.service';

@ApiTags('My virtual organizations')
@Controller('v1/me')
export class MyVirtualOrganizationsController {
  constructor(private readonly memberships: MyVirtualOrganizationsService) {}
  @Get('virtual-organizations') @AuthenticatedOnly()
  self(@CurrentActor() actor: ActorContext) { return this.memberships.self(actor); }
}
