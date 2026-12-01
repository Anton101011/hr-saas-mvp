import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { AuthenticatedOnly, CurrentActor, RequirePermissions } from '../auth/auth.decorators';
import { ActorContext } from '../auth/auth.types';
import { CompleteDevelopmentActionInput, CreateDevelopmentActionInput, CreateDevelopmentGoalInput, CreateDevelopmentPlanInput, CreateTalentNominationInput, ReviewTalentNominationInput, UpdateDevelopmentPlanInput } from './talent.dto';
import { TalentService } from './talent.service';

@ApiTags('Talent development')
@Controller('v1/talent')
export class TalentController {
  constructor(private readonly talent: TalentService) {}
  @Get('plans/mine') @RequirePermissions('talent.read_self')
  mine(@CurrentActor() actor: ActorContext) { return this.talent.mine(actor); }
  @Get('plans/team') @RequirePermissions('talent.manage')
  team(@CurrentActor() actor: ActorContext) { return this.talent.team(actor); }
  @Get('employees') @RequirePermissions('talent.manage')
  employees(@CurrentActor() actor: ActorContext, @Query('search') search = '') { return this.talent.employees(actor, search, 'talent.manage'); }
  @Get('nominatable-employees') @RequirePermissions('talent.nominate')
  nominatableEmployees(@CurrentActor() actor: ActorContext, @Query('search') search = '') { return this.talent.employees(actor, search, 'talent.nominate'); }
  @Get('career-profiles') @AuthenticatedOnly()
  careerProfiles(@CurrentActor() actor: ActorContext) { return this.talent.careerProfiles(actor); }
  @Get('competencies') @AuthenticatedOnly()
  competencies(@CurrentActor() actor: ActorContext) { return this.talent.competencies(actor); }
  @Get('training-sessions') @AuthenticatedOnly()
  trainingSessions(@CurrentActor() actor: ActorContext) { return this.talent.trainingSessions(actor); }
  @Get('plans/:id') @AuthenticatedOnly()
  detail(@CurrentActor() actor: ActorContext, @Param('id', new ParseUUIDPipe({ version: '4' })) id: string) { return this.talent.detail(actor, id); }
  @Post('plans') @AuthenticatedOnly()
  createPlan(@CurrentActor() actor: ActorContext, @Body() input: CreateDevelopmentPlanInput) { return this.talent.createPlan(actor, input); }
  @Post('plans/:id/goals') @AuthenticatedOnly()
  createGoal(@CurrentActor() actor: ActorContext, @Param('id', new ParseUUIDPipe({ version: '4' })) id: string, @Body() input: CreateDevelopmentGoalInput) { return this.talent.createGoal(actor, id, input); }
  @Patch('plans/:id') @AuthenticatedOnly()
  updatePlan(@CurrentActor() actor: ActorContext, @Param('id', new ParseUUIDPipe({ version: '4' })) id: string, @Body() input: UpdateDevelopmentPlanInput) { return this.talent.updatePlan(actor, id, input); }
  @Post('goals/:id/actions') @AuthenticatedOnly()
  createAction(@CurrentActor() actor: ActorContext, @Param('id', new ParseUUIDPipe({ version: '4' })) id: string, @Body() input: CreateDevelopmentActionInput) { return this.talent.createAction(actor, id, input); }
  @Post('actions/:id/complete') @AuthenticatedOnly()
  completeAction(@CurrentActor() actor: ActorContext, @Param('id', new ParseUUIDPipe({ version: '4' })) id: string, @Body() input: CompleteDevelopmentActionInput) { return this.talent.completeAction(actor, id, input); }
  @Get('positions') @RequirePermissions('talent.nominate')
  positions(@CurrentActor() actor: ActorContext) { return this.talent.positions(actor); }
  @Post('nominations') @RequirePermissions('talent.nominate')
  nominate(@CurrentActor() actor: ActorContext, @Body() input: CreateTalentNominationInput) { return this.talent.nominate(actor, input); }
  @Get('nominations') @RequirePermissions('talent.review')
  nominations(@CurrentActor() actor: ActorContext) { return this.talent.nominations(actor); }
  @Post('nominations/:id/review') @RequirePermissions('talent.review')
  review(@CurrentActor() actor: ActorContext, @Param('id', new ParseUUIDPipe({ version: '4' })) id: string, @Body() input: ReviewTalentNominationInput) { return this.talent.reviewNomination(actor, id, input); }
  @Get('nominations/:id/history') @AuthenticatedOnly()
  history(@CurrentActor() actor: ActorContext, @Param('id', new ParseUUIDPipe({ version: '4' })) id: string) { return this.talent.nominationHistory(actor, id); }
}
