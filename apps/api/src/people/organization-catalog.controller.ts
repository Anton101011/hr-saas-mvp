import { Body, Controller, Get, Param, Patch, Post, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { CurrentActor, RequirePermissions } from '../auth/auth.decorators';
import { ActorContext } from '../auth/auth.types';
import { OrganizationCatalogService } from './organization-catalog.service';
import { AssignJDDto, CatalogCreateDto, CatalogUpdateDto, LeaderBindingDto, PublishJDDto, VirtualMemberDto } from './organization-catalog.dto';

@ApiTags('Organization catalog')
@Controller('v1/organization')
export class OrganizationCatalogController {
  constructor(private readonly catalogService: OrganizationCatalogService) {}
  @Get('catalog') @RequirePermissions('organization.read')
  catalog(@CurrentActor() actor: ActorContext) { return this.catalogService.catalog(actor); }
  @Post('catalog/:kind') @RequirePermissions('organization.create')
  create(@CurrentActor() actor: ActorContext, @Param('kind') kind: string, @Body() input: CatalogCreateDto) { return this.catalogService.create(actor, kind, input); }
  @Patch('catalog/:kind/:id') @RequirePermissions('organization.update')
  update(@CurrentActor() actor: ActorContext, @Param('kind') kind: string, @Param('id') id: string, @Body() input: CatalogUpdateDto) { return this.catalogService.update(actor, kind, id, input); }
  @Get('jds/:id/versions') @RequirePermissions('organization.read')
  jdVersions(@CurrentActor() actor: ActorContext, @Param('id') id: string) { return this.catalogService.jdVersions(actor, id); }
  @Post('jds/:id/versions') @RequirePermissions('organization.update')
  publishJD(@CurrentActor() actor: ActorContext, @Param('id') id: string, @Body() input: PublishJDDto) { return this.catalogService.publishJD(actor, id, input); }
  @Get('positions/:id/jds') @RequirePermissions('organization.read')
  positionJDs(@CurrentActor() actor: ActorContext, @Param('id') id: string) { return this.catalogService.positionJDs(actor, id); }
  @Post('positions/:id/jds') @RequirePermissions('organization.update')
  assignJD(@CurrentActor() actor: ActorContext, @Param('id') id: string, @Body() input: AssignJDDto) { return this.catalogService.assignJD(actor, id, input); }
  @Post('position-jds/:id/end') @RequirePermissions('organization.update')
  endJD(@CurrentActor() actor: ActorContext, @Param('id') id: string) { return this.catalogService.end(actor, 'jd', id); }
  @Get('org-units/:id/leaders') @RequirePermissions('organization.read')
  leaders(@CurrentActor() actor: ActorContext, @Param('id') id: string, @Query('asOf') asOf?: string) { return this.catalogService.leaders(actor, id, asOf ? new Date(asOf) : undefined); }
  @Post('org-units/:id/leaders') @RequirePermissions('organization.update')
  bindLeader(@CurrentActor() actor: ActorContext, @Param('id') id: string, @Body() input: LeaderBindingDto) { return this.catalogService.bindLeader(actor, id, input); }
  @Post('leader-bindings/:id/end') @RequirePermissions('organization.update')
  endLeader(@CurrentActor() actor: ActorContext, @Param('id') id: string) { return this.catalogService.end(actor, 'leader', id); }
  @Get('virtual-orgs/:id/members') @RequirePermissions('organization.read')
  members(@CurrentActor() actor: ActorContext, @Param('id') id: string) { return this.catalogService.members(actor, id); }
  @Post('virtual-orgs/:id/members') @RequirePermissions('organization.update')
  addMember(@CurrentActor() actor: ActorContext, @Param('id') id: string, @Body() input: VirtualMemberDto) { return this.catalogService.addMember(actor, id, input); }
  @Post('virtual-memberships/:id/end') @RequirePermissions('organization.update')
  endMember(@CurrentActor() actor: ActorContext, @Param('id') id: string) { return this.catalogService.end(actor, 'member', id); }
}
