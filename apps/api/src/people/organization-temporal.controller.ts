import { Body, Controller, Get, HttpCode, Param, Patch, Post, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { CurrentActor, RequirePermissions } from '../auth/auth.decorators';
import { ActorContext } from '../auth/auth.types';
import { OrganizationTemporalService } from './organization-temporal.service';
import { OrganizationChangeInput, OrganizationDecisionInput } from './organization-temporal.dto';
@ApiTags('Organization history and change approval')
@Controller('v1/organization')
export class OrganizationTemporalController {
 constructor(private readonly service:OrganizationTemporalService) {}
 @Get('snapshot') @RequirePermissions('organization.read')
 snapshot(@CurrentActor() actor:ActorContext,@Query('asOf') at?:string,@Query('knownAt') knownAt?:string){return this.service.snapshot(actor,at,knownAt);}
 @Get('org-units/:id/versions') @RequirePermissions('organization.read')
 history(@CurrentActor() actor:ActorContext,@Param('id') id:string){return this.service.history(actor,id);}
 @Get('events') @RequirePermissions('organization.read')
 events(@CurrentActor() actor:ActorContext){return this.service.events(actor);}
 @Get('changes') @RequirePermissions('organization.read')
 changes(@CurrentActor() actor:ActorContext){return this.service.changes(actor);}
 @Post('changes') @RequirePermissions('organization.update')
 create(@CurrentActor() actor:ActorContext,@Body() body:OrganizationChangeInput){return this.service.save(actor,body);}
 @Patch('changes/:id') @RequirePermissions('organization.update')
 update(@CurrentActor() actor:ActorContext,@Param('id') id:string,@Body() body:OrganizationChangeInput){return this.service.save(actor,body,id);}
 @Post('changes/:id/submit') @HttpCode(200) @RequirePermissions('organization.update')
 submit(@CurrentActor() actor:ActorContext,@Param('id') id:string,@Body() body:OrganizationDecisionInput){return this.service.decide(actor,id,'submit',body);}
 @Post('changes/:id/approve') @HttpCode(200) @RequirePermissions('organization.changes.approve')
 approve(@CurrentActor() actor:ActorContext,@Param('id') id:string,@Body() body:OrganizationDecisionInput){return this.service.decide(actor,id,'approve',body);}
 @Post('changes/:id/reject') @HttpCode(200) @RequirePermissions('organization.changes.approve')
 reject(@CurrentActor() actor:ActorContext,@Param('id') id:string,@Body() body:OrganizationDecisionInput){return this.service.decide(actor,id,'reject',body);}
 @Post('changes/:id/withdraw') @HttpCode(200) @RequirePermissions('organization.update')
 withdraw(@CurrentActor() actor:ActorContext,@Param('id') id:string,@Body() body:OrganizationDecisionInput){return this.service.decide(actor,id,'withdraw',body);}
}
