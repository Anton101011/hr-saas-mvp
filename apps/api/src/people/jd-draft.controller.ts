import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { ActorContext } from '../auth/auth.types';
import { CurrentActor, RequirePermissions } from '../auth/auth.decorators';
import { JdDraftService } from './jd-draft.service';
import { CreateJdDraftDto, UpdateJdDraftDto, RetireJdDraftDto } from './jd-draft.dto';
import { JobStandardDecisionDto, JobStandardVersionDto } from './job-profile.dto';
@ApiTags('JD lifecycle')
@Controller('v1/organization/jd-drafts')
export class JdDraftController {
  constructor(private readonly drafts:JdDraftService) {}
  @Get() @RequirePermissions('organization.read')
  list(@CurrentActor() actor:ActorContext) {return this.drafts.list(actor);}
  @Post() @RequirePermissions('organization.update')
  create(@CurrentActor() actor:ActorContext,@Body() input:CreateJdDraftDto) {return this.drafts.create(actor,input);}
  @Patch(':id') @RequirePermissions('organization.update')
  update(@CurrentActor() actor:ActorContext,@Param('id',new ParseUUIDPipe({version:'4'})) id:string,@Body() input:UpdateJdDraftDto) {return this.drafts.update(actor,id,input);}
  @Post(':id/submit') @RequirePermissions('organization.update')
  submit(@CurrentActor() actor:ActorContext,@Param('id',new ParseUUIDPipe({version:'4'})) id:string,@Body() input:JobStandardVersionDto) {return this.drafts.submit(actor,id,input);}
  @Post(':id/decision') @RequirePermissions('organization.update')
  decide(@CurrentActor() actor:ActorContext,@Param('id',new ParseUUIDPipe({version:'4'})) id:string,@Body() input:JobStandardDecisionDto) {return this.drafts.decide(actor,id,input);}
  @Post(':id/retire') @RequirePermissions('organization.update')
  retire(@CurrentActor() actor:ActorContext,@Param('id',new ParseUUIDPipe({version:'4'})) id:string,@Body() input:RetireJdDraftDto) {return this.drafts.retire(actor,id,input);}
}
