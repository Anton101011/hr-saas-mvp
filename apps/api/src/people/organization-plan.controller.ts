import { Body, Controller, Get, Param, Post, Put } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentActor, RequirePermissions } from '../auth/auth.decorators';
import { ActorContext } from '../auth/auth.types';
import { OrganizationPlanDecisionInput, OrganizationPlanInput } from './organization-plan.dto';
import { OrganizationPlanService } from './organization-plan.service';
@ApiTags('Organization planning')
@Controller('v1/organization/plans')
export class OrganizationPlanController {
  constructor(private readonly plans:OrganizationPlanService) {}
  @Get() @RequirePermissions('organization.read') @ApiOperation({operationId:'listOrganizationPlans'}) list(@CurrentActor() actor:ActorContext){return this.plans.list(actor);}
  @Get(':id') @RequirePermissions('organization.read') @ApiOperation({operationId:'getOrganizationPlan'}) get(@CurrentActor() actor:ActorContext,@Param('id') id:string){return this.plans.get(actor,id);}
  @Post() @RequirePermissions('organization.update') @ApiOperation({operationId:'createOrganizationPlan'}) create(@CurrentActor() actor:ActorContext,@Body() input:OrganizationPlanInput){return this.plans.save(actor,input);}
  @Put(':id') @RequirePermissions('organization.update') @ApiOperation({operationId:'updateOrganizationPlan'}) update(@CurrentActor() actor:ActorContext,@Param('id') id:string,@Body() input:OrganizationPlanInput){return this.plans.save(actor,input,id);}
  @Post(':id/preview') @RequirePermissions('organization.update') @ApiOperation({operationId:'previewOrganizationPlan'}) preview(@CurrentActor() actor:ActorContext,@Param('id') id:string,@Body() input:OrganizationPlanDecisionInput){return this.plans.preview(actor,id,input);}
  @Post(':id/submit') @RequirePermissions('organization.update') @ApiOperation({operationId:'submitOrganizationPlan'}) submit(@CurrentActor() actor:ActorContext,@Param('id') id:string,@Body() input:OrganizationPlanDecisionInput){return this.plans.decide(actor,id,'submit',input);}
  @Post(':id/approve') @RequirePermissions('organization.changes.approve') @ApiOperation({operationId:'approveOrganizationPlan'}) approve(@CurrentActor() actor:ActorContext,@Param('id') id:string,@Body() input:OrganizationPlanDecisionInput){return this.plans.decide(actor,id,'approve',input);}
  @Post(':id/reject') @RequirePermissions('organization.changes.approve') @ApiOperation({operationId:'rejectOrganizationPlan'}) reject(@CurrentActor() actor:ActorContext,@Param('id') id:string,@Body() input:OrganizationPlanDecisionInput){return this.plans.decide(actor,id,'reject',input);}
  @Post(':id/withdraw') @RequirePermissions('organization.update') @ApiOperation({operationId:'withdrawOrganizationPlan'}) withdraw(@CurrentActor() actor:ActorContext,@Param('id') id:string,@Body() input:OrganizationPlanDecisionInput){return this.plans.decide(actor,id,'withdraw',input);}
}
