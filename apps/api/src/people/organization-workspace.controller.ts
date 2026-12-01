import { parseSnapshotTime } from '../platform/position-ledger.service';
import { Body, Controller, Get, HttpCode, Param, Patch, Post, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentActor, RequirePermissions } from '../auth/auth.decorators';
import { ActorContext } from '../auth/auth.types';
import { CostCenterInput, CostCenterUpdate, OrgLeaderInput, OrgMetadataInput } from './organization-workspace.dto';
import { OrganizationWorkspaceService } from './organization-workspace.service';
@ApiTags('Organization workspace')
@Controller('v1')
export class OrganizationWorkspaceController {
  constructor(private readonly service: OrganizationWorkspaceService) {}
  @Get('cost-centers') @RequirePermissions('organization.read') @ApiOperation({ operationId: 'listCostCenters' })
  list(@CurrentActor() actor: ActorContext,@Query('asOf') asOf?:string) { return this.service.listCostCenters(actor,parseSnapshotTime(asOf)); }
  @Post('cost-centers') @RequirePermissions('organization.create') @ApiOperation({ operationId: 'createCostCenter' })
  create(@CurrentActor() actor: ActorContext, @Body() input: CostCenterInput) { return this.service.createCostCenter(actor, input); }
  @Patch('cost-centers/:id') @RequirePermissions('organization.update') @ApiOperation({ operationId: 'updateCostCenter' })
  updateCost(@CurrentActor() actor: ActorContext, @Param('id') id: string, @Body() input: CostCenterUpdate) { return this.service.updateCostCenter(actor, id, input); }
  @Patch('org-units/:id/metadata') @RequirePermissions('organization.update') @ApiOperation({ operationId: 'updateOrgMetadata' })
  metadata(@CurrentActor() actor: ActorContext, @Param('id') id: string, @Body() input: OrgMetadataInput) { return this.service.updateMetadata(actor, id, input); }
  @Get('org-units/:id/leaders') @RequirePermissions('organization.read') @ApiOperation({ operationId: 'listOrgLeaders' })
  leaders(@CurrentActor() actor: ActorContext, @Param('id') id: string) { return this.service.listLeaders(actor.tenantId, id); }
  @Post('org-units/:id/leaders') @RequirePermissions('organization.update') @ApiOperation({ operationId: 'createOrgLeader' })
  addLeader(@CurrentActor() actor: ActorContext, @Param('id') id: string, @Body() input: OrgLeaderInput) { return this.service.createLeader(actor, id, input); }
  @Post('org-leaders/:id/end') @HttpCode(200) @RequirePermissions('organization.update') @ApiOperation({ operationId: 'endOrgLeader' })
  endLeader(@CurrentActor() actor: ActorContext, @Param('id') id: string) { return this.service.endLeader(actor, id); }
}
