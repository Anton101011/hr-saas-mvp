import { Controller, Get, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentActor, RequirePermissions } from '../auth/auth.decorators';
import { ActorContext } from '../auth/auth.types';
import { OrganizationTypeRulesService } from './organization-type-rules.service';

@ApiTags('Organization type rules')
@Controller('v1/organization')
export class OrganizationTypeRulesController {
  constructor(private readonly service: OrganizationTypeRulesService) {}
  @Get('type-rules') @RequirePermissions('organization.read')
  @ApiOperation({ operationId: 'getOrganizationTypeRules' })
  list(@CurrentActor() actor: ActorContext) { return this.service.list(actor); }
  @Get('type-audit') @RequirePermissions('organization.read')
  @ApiOperation({ operationId: 'getOrganizationTypeAudit' })
  audit(@CurrentActor() actor: ActorContext, @Query('asOf') asOf?: string) { return this.service.audit(actor, asOf); }
}
