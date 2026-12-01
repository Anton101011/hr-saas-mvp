import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentActor, RequirePermissions } from '../auth/auth.decorators';
import { ActorContext } from '../auth/auth.types';
import { CreateOrganizationIdentityDto, OrganizationIdentityQuery } from './organization-identity.dto';
import { OrganizationIdentityService } from './organization-identity.service';
@ApiTags('Organization identities')
@Controller('v1/organization/identities')
export class OrganizationIdentityController {
  constructor(private readonly service: OrganizationIdentityService) {}
  @Get() @RequirePermissions('organization.read') @ApiOperation({ operationId: 'listOrganizationIdentities' })
  list(@CurrentActor() actor: ActorContext, @Query() query: OrganizationIdentityQuery) { return this.service.list(actor, query); }
  @Post() @RequirePermissions('organization.create') @ApiOperation({ operationId: 'createOrganizationIdentity' })
  create(@CurrentActor() actor: ActorContext, @Body() body: CreateOrganizationIdentityDto) { return this.service.create(actor, body); }
  @Get(':id/versions') @RequirePermissions('organization.read') @ApiOperation({ operationId: 'getOrganizationIdentityVersions' })
  versions(@CurrentActor() actor: ActorContext, @Param('id', new ParseUUIDPipe({ version: '4' })) id: string) { return this.service.versions(actor, id); }
}
