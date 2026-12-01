import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { ActorContext } from '../auth/auth.types';
import { AuthenticatedOnly, CurrentActor, RequirePermissions } from '../auth/auth.decorators';
import { parseSnapshotTime } from '../platform/position-ledger.service';
import { JobProfileService } from './job-profile.service';
import { BindJobProfileDto, CreateJobProfileDto, JobStandardDecisionDto, JobStandardVersionDto, UpdateJobProfileDto } from './job-profile.dto';
@ApiTags('Job profiles')
@Controller('v1/organization')
export class JobProfileController {
  constructor(private readonly profiles:JobProfileService) {}
  @Get('job-profiles') @RequirePermissions('organization.read')
  list(@CurrentActor() actor:ActorContext) {return this.profiles.list(actor);}
  @Post('job-profiles') @RequirePermissions('organization.update')
  create(@CurrentActor() actor:ActorContext,@Body() input:CreateJobProfileDto) {return this.profiles.create(actor,input);}
  @Patch('job-profiles/:id') @RequirePermissions('organization.update')
  update(@CurrentActor() actor:ActorContext,@Param('id',new ParseUUIDPipe({version:'4'})) id:string,@Body() input:UpdateJobProfileDto) {return this.profiles.update(actor,id,input);}
  @Post('job-profiles/:id/submit') @RequirePermissions('organization.update')
  submit(@CurrentActor() actor:ActorContext,@Param('id',new ParseUUIDPipe({version:'4'})) id:string,@Body() input:JobStandardVersionDto) {return this.profiles.submit(actor,id,input);}
  @Post('job-profiles/:id/decision') @RequirePermissions('organization.update')
  decide(@CurrentActor() actor:ActorContext,@Param('id',new ParseUUIDPipe({version:'4'})) id:string,@Body() input:JobStandardDecisionDto) {return this.profiles.decide(actor,id,input);}
  @Get('job-profiles/:id/versions') @RequirePermissions('organization.read')
  versions(@CurrentActor() actor:ActorContext,@Param('id',new ParseUUIDPipe({version:'4'})) id:string) {return this.profiles.versions(actor,id);}
  @Get('positions/:id/profile') @RequirePermissions('organization.read')
  bindings(@CurrentActor() actor:ActorContext,@Param('id',new ParseUUIDPipe({version:'4'})) id:string,@Query('asOf') asOf?:string) {return this.profiles.bindings(actor,id,parseSnapshotTime(asOf));}
  @Post('positions/:id/profile') @RequirePermissions('organization.update')
  bind(@CurrentActor() actor:ActorContext,@Param('id',new ParseUUIDPipe({version:'4'})) id:string,@Body() input:BindJobProfileDto) {return this.profiles.bind(actor,id,input);}
}

@ApiTags('My job standards')
@Controller('v1/me')
export class JobProfileSelfController {
  constructor(private readonly profiles:JobProfileService) {}
  @Get('job-standards') @AuthenticatedOnly()
  self(@CurrentActor() actor:ActorContext) {return this.profiles.self(actor);}
}
