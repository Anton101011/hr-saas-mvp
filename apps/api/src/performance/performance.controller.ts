import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { AuthenticatedOnly, CurrentActor, RequirePermissions } from '../auth/auth.decorators';
import { ActorContext } from '../auth/auth.types';
import { CreatePerformanceCycleInput, CreatePerformanceGoalInput, CreatePerformanceReviewInput, PerformanceAppealResolutionInput, PerformanceCycleStatusInput, PerformanceGoalResultInput, PerformanceManagerSubmitInput, PerformanceResponseInput, PerformanceSelfSubmitInput } from './performance.dto';
import { PerformanceService } from './performance.service';

@ApiTags('Performance')
@Controller('v1/performance')
export class PerformanceController {
  constructor(private readonly performance: PerformanceService) {}
  @Get('cycles') @AuthenticatedOnly()
  cycles(@CurrentActor() actor: ActorContext) { return this.performance.cycles(actor); }
  @Get('employees') @RequirePermissions('performance.manage')
  employees(@CurrentActor() actor: ActorContext, @Query('search') search = '') { return this.performance.employees(actor, search); }
  @Post('cycles') @RequirePermissions('performance.manage')
  createCycle(@CurrentActor() actor: ActorContext, @Body() input: CreatePerformanceCycleInput) { return this.performance.createCycle(actor, input); }
  @Patch('cycles/:id') @RequirePermissions('performance.manage')
  updateCycle(@CurrentActor() actor: ActorContext, @Param('id', new ParseUUIDPipe({ version: '4' })) id: string, @Body() input: PerformanceCycleStatusInput) { return this.performance.updateCycle(actor, id, input); }
  @Post('reviews') @RequirePermissions('performance.manage')
  createReview(@CurrentActor() actor: ActorContext, @Body() input: CreatePerformanceReviewInput) { return this.performance.createReview(actor, input); }
  @Get('reviews/mine') @RequirePermissions('performance.read_self')
  mine(@CurrentActor() actor: ActorContext) { return this.performance.listMine(actor); }
  @Get('reviews/manager') @RequirePermissions('performance.review')
  managerList(@CurrentActor() actor: ActorContext) { return this.performance.listManager(actor); }
  @Post('reviews/:id/goals') @RequirePermissions('performance.review')
  createGoal(@CurrentActor() actor: ActorContext, @Param('id', new ParseUUIDPipe({ version: '4' })) id: string, @Body() input: CreatePerformanceGoalInput) { return this.performance.createGoal(actor, id, input); }
  @Patch('goals/:id/self-result') @RequirePermissions('performance.self_assess')
  selfGoal(@CurrentActor() actor: ActorContext, @Param('id', new ParseUUIDPipe({ version: '4' })) id: string, @Body() input: PerformanceGoalResultInput) { return this.performance.setGoalResult(actor, id, input, 'self'); }
  @Patch('goals/:id/manager-result') @RequirePermissions('performance.review')
  managerGoal(@CurrentActor() actor: ActorContext, @Param('id', new ParseUUIDPipe({ version: '4' })) id: string, @Body() input: PerformanceGoalResultInput) { return this.performance.setGoalResult(actor, id, input, 'manager'); }
  @Post('reviews/:id/self-submit') @RequirePermissions('performance.self_assess')
  selfSubmit(@CurrentActor() actor: ActorContext, @Param('id', new ParseUUIDPipe({ version: '4' })) id: string, @Body() input: PerformanceSelfSubmitInput) { return this.performance.selfSubmit(actor, id, input); }
  @Post('reviews/:id/manager-submit') @RequirePermissions('performance.review')
  managerSubmit(@CurrentActor() actor: ActorContext, @Param('id', new ParseUUIDPipe({ version: '4' })) id: string, @Body() input: PerformanceManagerSubmitInput) { return this.performance.managerSubmit(actor, id, input); }
  @Post('reviews/:id/respond') @RequirePermissions('performance.respond_self')
  respond(@CurrentActor() actor: ActorContext, @Param('id', new ParseUUIDPipe({ version: '4' })) id: string, @Body() input: PerformanceResponseInput) { return this.performance.respond(actor, id, input); }
  @Post('reviews/:id/resolve-appeal') @RequirePermissions('performance.review')
  resolveAppeal(@CurrentActor() actor: ActorContext, @Param('id', new ParseUUIDPipe({ version: '4' })) id: string, @Body() input: PerformanceAppealResolutionInput) { return this.performance.resolveAppeal(actor, id, input); }
  @Get('reviews/:id') @AuthenticatedOnly()
  detail(@CurrentActor() actor: ActorContext, @Param('id', new ParseUUIDPipe({ version: '4' })) id: string) { return this.performance.detail(actor, id); }
  @Get('reviews/:id/history') @AuthenticatedOnly()
  history(@CurrentActor() actor: ActorContext, @Param('id', new ParseUUIDPipe({ version: '4' })) id: string) { return this.performance.history(actor, id); }
}
