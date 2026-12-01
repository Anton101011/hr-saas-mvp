import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { CurrentActor, RequirePermissions } from '../auth/auth.decorators';
import { ActorContext } from '../auth/auth.types';
import { CreateTrainingCourseInput, CreateTrainingSessionInput, RecordTrainingAttendanceInput, TrainingFeedbackInput, UpdateTrainingCourseInput, UpdateTrainingSessionInput } from './training.dto';
import { TrainingService } from './training.service';

@ApiTags('Training')
@Controller('v1/training')
export class TrainingController {
  constructor(private readonly training: TrainingService) {}

  @Get('sessions') @RequirePermissions('training.read')
  list(@CurrentActor() actor: ActorContext) { return this.training.list(actor); }

  @Post('courses') @RequirePermissions('training.manage')
  createCourse(@CurrentActor() actor: ActorContext, @Body() input: CreateTrainingCourseInput) { return this.training.createCourse(actor, input); }

  @Patch('courses/:id') @RequirePermissions('training.manage')
  updateCourse(@CurrentActor() actor: ActorContext, @Param('id', new ParseUUIDPipe({ version: '4' })) id: string, @Body() input: UpdateTrainingCourseInput) { return this.training.updateCourse(actor, id, input); }

  @Post('courses/:id/sessions') @RequirePermissions('training.manage')
  createSession(@CurrentActor() actor: ActorContext, @Param('id', new ParseUUIDPipe({ version: '4' })) id: string, @Body() input: CreateTrainingSessionInput) { return this.training.createSession(actor, id, input); }

  @Patch('sessions/:id') @RequirePermissions('training.manage')
  updateSession(@CurrentActor() actor: ActorContext, @Param('id', new ParseUUIDPipe({ version: '4' })) id: string, @Body() input: UpdateTrainingSessionInput) { return this.training.updateSession(actor, id, input); }

  @Get('sessions/:id/participants') @RequirePermissions('training.attendance_manage')
  participants(@CurrentActor() actor: ActorContext, @Param('id', new ParseUUIDPipe({ version: '4' })) id: string) { return this.training.listParticipants(actor, id); }

  @Get('sessions/:id/feedback') @RequirePermissions('training.manage')
  feedbackList(@CurrentActor() actor: ActorContext, @Param('id', new ParseUUIDPipe({ version: '4' })) id: string) { return this.training.listFeedback(actor, id); }

  @Post('sessions/:id/enroll') @RequirePermissions('training.enroll_self')
  enroll(@CurrentActor() actor: ActorContext, @Param('id', new ParseUUIDPipe({ version: '4' })) id: string) { return this.training.enroll(actor, id); }

  @Post('participations/:id/attendance') @HttpCode(200) @RequirePermissions('training.attendance_manage')
  attendance(@CurrentActor() actor: ActorContext, @Param('id', new ParseUUIDPipe({ version: '4' })) id: string, @Body() input: RecordTrainingAttendanceInput) { return this.training.recordAttendance(actor, id, input); }

  @Post('sessions/:id/feedback') @RequirePermissions('training.feedback_self')
  feedback(@CurrentActor() actor: ActorContext, @Param('id', new ParseUUIDPipe({ version: '4' })) id: string, @Body() input: TrainingFeedbackInput) { return this.training.submitFeedback(actor, id, input); }
}
