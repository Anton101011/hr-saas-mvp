import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { CurrentActor, RequirePermissions } from '../auth/auth.decorators';
import { ActorContext } from '../auth/auth.types';
import { AssignLearningInput, CancelLearningInput, LearningCourseFeedbackInput, LearningEmployeeQuery, LearningListQuery, UpdateLearningInput, UpdateLearningProgressInput } from './learning.dto';
import { LearningService } from './learning.service';

@ApiTags('Learning assignments')
@Controller('v1/learning-assignments')
export class LearningController {
  constructor(private readonly learning: LearningService) {}
  @Get() @RequirePermissions('learning.read')
  list(@CurrentActor() actor: ActorContext, @Query() query: LearningListQuery) { return this.learning.list(actor, query); }
  @Get('mine') @RequirePermissions('learning.read')
  mine(@CurrentActor() actor: ActorContext, @Query() query: LearningListQuery) { return this.learning.mine(actor, query); }
  @Get('mine/:id') @RequirePermissions('learning.read')
  mineOne(@CurrentActor() actor: ActorContext, @Param('id', new ParseUUIDPipe({ version: '4' })) id: string) { return this.learning.mineOne(actor, id); }
  @Get('team-overview') @RequirePermissions('learning.read')
  teamOverview(@CurrentActor() actor: ActorContext, @Query() query: LearningListQuery) { return this.learning.teamOverview(actor, query); }
  @Get('eligible-employees') @RequirePermissions('learning.assign')
  eligibleEmployees(@CurrentActor() actor: ActorContext, @Query() query: LearningEmployeeQuery) { return this.learning.eligibleEmployees(actor, query); }
  @Post() @RequirePermissions('learning.assign')
  assign(@CurrentActor() actor: ActorContext, @Body() input: AssignLearningInput) { return this.learning.assign(actor, input); }
  @Patch(':id') @RequirePermissions('learning.update_self')
  updateSelf(@CurrentActor() actor: ActorContext, @Param('id', new ParseUUIDPipe({ version: '4' })) id: string, @Body() input: UpdateLearningInput) { return this.learning.updateSelf(actor, id, input); }
  @Patch(':id/progress') @RequirePermissions('learning.update_self')
  updateProgress(@CurrentActor() actor: ActorContext, @Param('id', new ParseUUIDPipe({ version: '4' })) id: string, @Body() input: UpdateLearningProgressInput) { return this.learning.updateProgress(actor, id, input); }
  @Post(':id/feedback') @RequirePermissions('learning.update_self')
  submitFeedback(@CurrentActor() actor: ActorContext, @Param('id', new ParseUUIDPipe({ version: '4' })) id: string, @Body() input: LearningCourseFeedbackInput) { return this.learning.submitCourseFeedback(actor, id, input); }
  @Post(':id/cancel') @HttpCode(200) @RequirePermissions('learning.assign')
  cancel(@CurrentActor() actor: ActorContext, @Param('id', new ParseUUIDPipe({ version: '4' })) id: string, @Body() input: CancelLearningInput) { return this.learning.cancel(actor, id, input); }
}
