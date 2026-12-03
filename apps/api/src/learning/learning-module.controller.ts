import { Body, Controller, Delete, Get, Header, Headers, HttpCode, Param, ParseUUIDPipe, Patch, Post, Put, Query, Res, StreamableFile, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiTags } from '@nestjs/swagger';
import { CurrentActor, Public, RequirePermissions } from '../auth/auth.decorators';
import { ActorContext } from '../auth/auth.types';
import { AssignmentRuleInput, AssessmentAttemptInput, AssessmentInput, AssessmentReviewInput, AttendanceStatusInput, CheckInInput, CoursewareCategoryInput, CoursewareInput, CredentialRevocationInput, LearningAnalyticsQuery, LearningAudienceSegmentInput, LearningCampaignEnabledInput, LearningCampaignInput, LearningCompetencyEvidenceReviewInput, LearningCourseInput, LearningCourseReviewInput, LearningNominationInput, LearningPathAssignmentInput, LearningPathInput, LearningSessionInput, LearningSessionUpdateInput, QuestionBankItemInput, ScormRuntimeInput, SurveyInput, SurveyResponseInput, TrainerNoteInput } from './learning-module.dto';
import { LearningModuleService } from './learning-module.service';

@ApiTags('Learning and training')
@Controller('v1/learning')
export class LearningModuleController {
  constructor(private readonly learning: LearningModuleService) {}

  @Get('courseware/categories') @RequirePermissions('learning.read')
  categories(@CurrentActor() actor: ActorContext) { return this.learning.listCategories(actor); }
  @Post('courseware/categories') @RequirePermissions('learning.courseware_manage')
  createCategory(@CurrentActor() actor: ActorContext, @Body() input: CoursewareCategoryInput) { return this.learning.createCategory(actor, input); }
  @Get('courseware') @RequirePermissions('learning.read')
  courseware(@CurrentActor() actor: ActorContext, @Query('categoryId') categoryId?: string, @Query('search') search?: string) { return this.learning.listCourseware(actor, { categoryId, search }); }
  @Post('courseware') @RequirePermissions('learning.courseware_manage') @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 25 * 1024 * 1024 } }))
  createCourseware(@CurrentActor() actor: ActorContext, @Body() input: CoursewareInput, @UploadedFile() file?: { buffer: Buffer; originalname: string; mimetype: string; size: number }) { return this.learning.createCourseware(actor, input, file); }
  @Put('courseware/:id') @RequirePermissions('learning.courseware_manage') @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 25 * 1024 * 1024 } }))
  replaceCourseware(@CurrentActor() actor: ActorContext, @Param('id', new ParseUUIDPipe({ version: '4' })) id: string, @Body() input: CoursewareInput, @UploadedFile() file?: { buffer: Buffer; originalname: string; mimetype: string; size: number }) { return this.learning.replaceCourseware(actor, id, input, file); }
  @Get('courseware/:id/content') @RequirePermissions('learning.read')
  async coursewareContent(@CurrentActor() actor: ActorContext, @Param('id', new ParseUUIDPipe({ version: '4' })) id: string, @Query('version') version?: string) {
    const versionNumber = version && /^\d+$/.test(version) ? Number(version) : undefined;
    const content = await this.learning.readCourseware(actor, id, versionNumber);
    if (content.kind === 'external') return { fileName: content.fileName, mimeType: content.mimeType, externalUrl: content.externalUrl };
    return new StreamableFile(content.buffer, { type: content.mimeType, disposition: `inline; filename*=UTF-8''${encodeURIComponent(content.fileName)}` });
  }
  @Get('courseware/:id/access-link') @RequirePermissions('learning.read')
  accessLink(@CurrentActor() actor: ActorContext, @Param('id', new ParseUUIDPipe({ version: '4' })) id: string, @Query('version') version?: string) {
    const versionNumber = version && /^\d+$/.test(version) ? Number(version) : undefined;
    return this.learning.createCoursewareAccessLink(actor, id, versionNumber);
  }
  @Get('content/:token') @Public()
  async signedContent(@Param('token') token: string) {
    const content = await this.learning.readSignedCourseware(token);
    if (content.kind === 'external') return { externalUrl: content.externalUrl };
    return new StreamableFile(content.buffer, { type: content.mimeType, disposition: `inline; filename*=UTF-8''${encodeURIComponent(content.fileName)}` });
  }

  @Post('assignments/:id/scorm/:activityId/launch') @RequirePermissions('learning.read')
  launchScorm(@CurrentActor() actor: ActorContext, @Param('id', new ParseUUIDPipe({ version: '4' })) id: string, @Param('activityId') activityId: string) { return this.learning.launchScormActivity(actor, id, activityId); }
  @Get('scorm/runtime/launch-data') @Public() @Header('Cache-Control', 'no-store')
  scormLaunchData(@Headers('authorization') authorization?: string) { return this.learning.scormLaunchData(authorization); }
  @Get('scorm/runtime/file') @Public() @Header('Cache-Control', 'no-store') @Header('X-Content-Type-Options', 'nosniff')
  async scormFile(@Headers('authorization') authorization: string | undefined, @Headers('range') range: string | undefined, @Query('path') path: string, @Res({ passthrough: true }) response: { statusCode: number; setHeader(name: string, value: string): void }) {
    const file = await this.learning.scormPackageFile(authorization, path, range);
    response.statusCode = file.status;
    response.setHeader('Accept-Ranges', 'bytes');
    response.setHeader('Content-Length', String(file.buffer.length));
    if (file.contentRange) response.setHeader('Content-Range', file.contentRange);
    return new StreamableFile(file.buffer, { type: file.mimeType, disposition: 'inline', length: file.buffer.length });
  }
  @Put('scorm/runtime/commit') @Public() @Header('Cache-Control', 'no-store')
  commitScorm(@Headers('authorization') authorization: string | undefined, @Body() input: ScormRuntimeInput) { return this.learning.commitScormRuntime(authorization, input); }
  @Post('scorm/runtime/finish') @Public() @Header('Cache-Control', 'no-store')
  finishScorm(@Headers('authorization') authorization: string | undefined, @Body() input: ScormRuntimeInput) { return this.learning.finishScormRuntime(authorization, input); }

  @Get('courses') @RequirePermissions('learning.read')
  courses(@CurrentActor() actor: ActorContext) { return this.learning.listCourses(actor); }
  @Get('assignment-options') @RequirePermissions('learning.assign')
  assignmentOptions(@CurrentActor() actor: ActorContext) { return this.learning.assignmentOptions(actor); }
  @Get('recommendations/mine') @RequirePermissions('learning.read')
  recommendations(@CurrentActor() actor: ActorContext) { return this.learning.myCompetencyRecommendations(actor); }
  @Get('competencies') @RequirePermissions('learning.course_manage')
  competencies(@CurrentActor() actor: ActorContext) { return this.learning.listCompetencies(actor); }
  @Get('credentials/mine') @RequirePermissions('learning.read')
  myCredentials(@CurrentActor() actor: ActorContext) { return this.learning.myCredentials(actor); }
  @Get('credentials') @RequirePermissions('learning.analytics.read')
  credentials(@CurrentActor() actor: ActorContext) { return this.learning.listCredentials(actor); }
  @Get('competency-evidence') @RequirePermissions('learning.analytics.read')
  competencyEvidence(@CurrentActor() actor: ActorContext) { return this.learning.competencyEvidenceQueue(actor); }
  @Get('competency-evidence/mine') @RequirePermissions('learning.read')
  myCompetencyEvidence(@CurrentActor() actor: ActorContext) { return this.learning.myCompetencyEvidence(actor); }
  @Post('competency-evidence/:id/review') @HttpCode(200) @RequirePermissions('learning.analytics.read', 'organization.update', 'employees.read_private')
  reviewCompetencyEvidence(@CurrentActor() actor: ActorContext, @Param('id', new ParseUUIDPipe({ version: '4' })) id: string, @Body() input: LearningCompetencyEvidenceReviewInput) { return this.learning.reviewCompetencyEvidence(actor, id, input); }
  @Post('credentials/:id/revoke') @HttpCode(200) @RequirePermissions('learning.analytics.read')
  revokeCredential(@CurrentActor() actor: ActorContext, @Param('id', new ParseUUIDPipe({ version: '4' })) id: string, @Body() input: CredentialRevocationInput) { return this.learning.revokeCredential(actor, id, input.reason); }
  @Post('courses') @RequirePermissions('learning.course_manage')
  createCourse(@CurrentActor() actor: ActorContext, @Body() input: LearningCourseInput) { return this.learning.createCourse(actor, input); }
  @Get('courses/review-queue') @RequirePermissions('learning.course_review')
  courseReviewQueue(@CurrentActor() actor: ActorContext) { return this.learning.courseReviewQueue(actor); }
  @Get('courses/:id') @RequirePermissions('learning.read')
  course(@CurrentActor() actor: ActorContext, @Param('id', new ParseUUIDPipe({ version: '4' })) id: string) { return this.learning.getCourse(actor, id); }
  @Post('courses/:id/enroll') @RequirePermissions('learning.read')
  enrollCourse(@CurrentActor() actor: ActorContext, @Param('id', new ParseUUIDPipe({ version: '4' })) id: string) { return this.learning.enrollCourse(actor, id); }
  @Patch('courses/:id') @RequirePermissions('learning.course_manage')
  updateCourse(@CurrentActor() actor: ActorContext, @Param('id', new ParseUUIDPipe({ version: '4' })) id: string, @Body() input: LearningCourseInput) { return this.learning.updateCourse(actor, id, input); }
  @Post('courses/:id/publish') @RequirePermissions('learning.course_manage')
  publishCourse(@CurrentActor() actor: ActorContext, @Param('id', new ParseUUIDPipe({ version: '4' })) id: string) { return this.learning.publishCourse(actor, id); }
  @Post('courses/:id/submit-review') @RequirePermissions('learning.course_manage')
  submitCourseForReview(@CurrentActor() actor: ActorContext, @Param('id', new ParseUUIDPipe({ version: '4' })) id: string) { return this.learning.submitCourseForReview(actor, id); }
  @Post('course-versions/:id/review') @RequirePermissions('learning.course_review')
  reviewCourseVersion(@CurrentActor() actor: ActorContext, @Param('id', new ParseUUIDPipe({ version: '4' })) id: string, @Body() input: LearningCourseReviewInput) { return this.learning.reviewCourseVersion(actor, id, input); }
  @Post('courses/:id/archive') @HttpCode(200) @RequirePermissions('learning.course_manage')
  archiveCourse(@CurrentActor() actor: ActorContext, @Param('id', new ParseUUIDPipe({ version: '4' })) id: string) { return this.learning.archiveCourse(actor, id); }
  @Post('courses/:id/restore') @HttpCode(200) @RequirePermissions('learning.course_manage')
  restoreCourse(@CurrentActor() actor: ActorContext, @Param('id', new ParseUUIDPipe({ version: '4' })) id: string) { return this.learning.restoreCourse(actor, id); }

  @Post('assignments/preview') @RequirePermissions('learning.assign')
  previewAssignment(@CurrentActor() actor: ActorContext, @Body() input: AssignmentRuleInput) { return this.learning.previewAssignment(actor, input); }
  @Post('assignments') @RequirePermissions('learning.assign')
  assignCourse(@CurrentActor() actor: ActorContext, @Body() input: AssignmentRuleInput) { return this.learning.assignCourse(actor, input); }
  @Get('nominations/mine') @RequirePermissions('learning.read')
  myNominations(@CurrentActor() actor: ActorContext) { return this.learning.myNominations(actor); }
  @Get('nominations') @RequirePermissions('learning.assign')
  nominations(@CurrentActor() actor: ActorContext) { return this.learning.listNominations(actor); }
  @Post('nominations') @RequirePermissions('learning.assign')
  nominate(@CurrentActor() actor: ActorContext, @Body() input: LearningNominationInput) { return this.learning.nominate(actor, input); }
  @Post('nominations/:id/withdraw') @HttpCode(200) @RequirePermissions('learning.assign')
  withdrawNomination(@CurrentActor() actor: ActorContext, @Param('id', new ParseUUIDPipe({ version: '4' })) id: string) { return this.learning.withdrawNomination(actor, id); }
  @Get('campaigns') @RequirePermissions('learning.assign')
  campaigns(@CurrentActor() actor: ActorContext) { return this.learning.listCampaigns(actor); }
  @Post('campaigns') @RequirePermissions('learning.assign')
  createCampaign(@CurrentActor() actor: ActorContext, @Body() input: LearningCampaignInput) { return this.learning.createCampaign(actor, input); }
  @Patch('campaigns/:id/enabled') @RequirePermissions('learning.assign')
  setCampaignEnabled(@CurrentActor() actor: ActorContext, @Param('id', new ParseUUIDPipe({ version: '4' })) id: string, @Body() input: LearningCampaignEnabledInput) { return this.learning.setCampaignEnabled(actor, id, input.enabled); }
  @Get('audience-segments') @RequirePermissions('learning.assign')
  audienceSegments(@CurrentActor() actor: ActorContext) { return this.learning.listAudienceSegments(actor); }
  @Post('audience-segments') @RequirePermissions('learning.assign')
  createAudienceSegment(@CurrentActor() actor: ActorContext, @Body() input: LearningAudienceSegmentInput) { return this.learning.createAudienceSegment(actor, input); }
  @Put('audience-segments/:id') @RequirePermissions('learning.assign')
  updateAudienceSegment(@CurrentActor() actor: ActorContext, @Param('id', new ParseUUIDPipe({ version: '4' })) id: string, @Body() input: LearningAudienceSegmentInput) { return this.learning.updateAudienceSegment(actor, id, input); }
  @Delete('audience-segments/:id') @HttpCode(200) @RequirePermissions('learning.assign')
  deleteAudienceSegment(@CurrentActor() actor: ActorContext, @Param('id', new ParseUUIDPipe({ version: '4' })) id: string) { return this.learning.deleteAudienceSegment(actor, id); }
  @Get('paths') @RequirePermissions('learning.read')
  paths(@CurrentActor() actor: ActorContext) { return this.learning.listPaths(actor); }
  @Post('paths') @RequirePermissions('learning.course_manage')
  createPath(@CurrentActor() actor: ActorContext, @Body() input: LearningPathInput) { return this.learning.createPath(actor, input); }
  @Put('paths/:id') @RequirePermissions('learning.course_manage')
  updatePath(@CurrentActor() actor: ActorContext, @Param('id', new ParseUUIDPipe({ version: '4' })) id: string, @Body() input: LearningPathInput) { return this.learning.updatePath(actor, id, input); }
  @Post('paths/:id/publish') @RequirePermissions('learning.course_manage')
  publishPath(@CurrentActor() actor: ActorContext, @Param('id', new ParseUUIDPipe({ version: '4' })) id: string) { return this.learning.publishPath(actor, id); }
  @Post('paths/:id/enroll') @RequirePermissions('learning.read')
  enrollPath(@CurrentActor() actor: ActorContext, @Param('id', new ParseUUIDPipe({ version: '4' })) id: string) { return this.learning.enrollPath(actor, id); }
  @Post('paths/:id/assignments') @RequirePermissions('learning.assign')
  assignPath(@CurrentActor() actor: ActorContext, @Param('id', new ParseUUIDPipe({ version: '4' })) id: string, @Body() input: LearningPathAssignmentInput) { return this.learning.assignPath(actor, id, input.rule, input.dueDate, input.reminderOffsets); }

  @Get('sessions') @RequirePermissions('learning.read')
  sessions(@CurrentActor() actor: ActorContext) { return this.learning.listSessions(actor); }
  @Get('sessions/:id') @RequirePermissions('learning.read')
  session(@CurrentActor() actor: ActorContext, @Param('id', new ParseUUIDPipe({ version: '4' })) id: string) { return this.learning.getLearnerSession(actor, id); }
  @Post('sessions') @RequirePermissions('learning.course_manage')
  createSession(@CurrentActor() actor: ActorContext, @Body() input: LearningSessionInput) { return this.learning.createSession(actor, input); }
  @Patch('sessions/:id') @RequirePermissions('learning.course_manage')
  updateSession(@CurrentActor() actor: ActorContext, @Param('id', new ParseUUIDPipe({ version: '4' })) id: string, @Body() input: LearningSessionUpdateInput) { return this.learning.updateSession(actor, id, input); }
  @Post('sessions/:id/cancel') @HttpCode(200) @RequirePermissions('learning.course_manage')
  cancelSession(@CurrentActor() actor: ActorContext, @Param('id', new ParseUUIDPipe({ version: '4' })) id: string) { return this.learning.cancelSession(actor, id); }
  @Post('sessions/:id/enroll') @RequirePermissions('learning.read')
  enroll(@CurrentActor() actor: ActorContext, @Param('id', new ParseUUIDPipe({ version: '4' })) id: string) { return this.learning.enroll(actor, id); }
  @Post('sessions/:id/withdraw') @HttpCode(200) @RequirePermissions('learning.read')
  withdraw(@CurrentActor() actor: ActorContext, @Param('id', new ParseUUIDPipe({ version: '4' })) id: string) { return this.learning.withdraw(actor, id); }
  @Post('sessions/:id/check-in') @HttpCode(200) @RequirePermissions('learning.read')
  checkIn(@CurrentActor() actor: ActorContext, @Param('id', new ParseUUIDPipe({ version: '4' })) id: string, @Body() input: CheckInInput) { return this.learning.checkIn(actor, id, input.token); }
  @Get('sessions/:id/enrollments') @RequirePermissions('training.attendance_manage')
  enrollments(@CurrentActor() actor: ActorContext, @Param('id', new ParseUUIDPipe({ version: '4' })) id: string) { return this.learning.listSessionEnrollments(actor, id); }
  @Post('enrollments/:id/attendance') @HttpCode(200) @RequirePermissions('training.attendance_manage')
  attendance(@CurrentActor() actor: ActorContext, @Param('id', new ParseUUIDPipe({ version: '4' })) id: string, @Body() input: AttendanceStatusInput) { return this.learning.markAttendance(actor, id, input.status); }

  @Get('question-bank') @RequirePermissions('learning.assessment_manage')
  questionBank(@CurrentActor() actor: ActorContext) { return this.learning.listQuestionBank(actor); }
  @Get('assessments') @RequirePermissions('learning.assessment_manage')
  assessments(@CurrentActor() actor: ActorContext) { return this.learning.listAssessments(actor); }
  @Post('question-bank') @RequirePermissions('learning.assessment_manage')
  createQuestion(@CurrentActor() actor: ActorContext, @Body() input: QuestionBankItemInput) { return this.learning.createQuestionBankItem(actor, input); }
  @Post('assessments') @RequirePermissions('learning.assessment_manage')
  createAssessment(@CurrentActor() actor: ActorContext, @Body() input: AssessmentInput) { return this.learning.createAssessment(actor, input); }
  @Get('assessments/:id') @RequirePermissions('learning.read')
  assessment(@CurrentActor() actor: ActorContext, @Param('id', new ParseUUIDPipe({ version: '4' })) id: string) { return this.learning.getAssessment(actor, id); }
  @Post('assessments/:id/attempts') @RequirePermissions('learning.read')
  attempt(@CurrentActor() actor: ActorContext, @Param('id', new ParseUUIDPipe({ version: '4' })) id: string, @Body() input: AssessmentAttemptInput) { return this.learning.submitAssessment(actor, id, input); }
  @Get('assessments/:id/attempts') @RequirePermissions('learning.assessment_manage')
  attempts(@CurrentActor() actor: ActorContext, @Param('id', new ParseUUIDPipe({ version: '4' })) id: string) { return this.learning.listAssessmentAttempts(actor, id); }
  @Get('assessment-review-queue') @RequirePermissions('learning.assessment_manage')
  assessmentReviewQueue(@CurrentActor() actor: ActorContext) { return this.learning.assessmentReviewQueue(actor); }
  @Patch('assessment-attempts/:id/review') @RequirePermissions('learning.assessment_manage')
  reviewAttempt(@CurrentActor() actor: ActorContext, @Param('id', new ParseUUIDPipe({ version: '4' })) id: string, @Body() input: AssessmentReviewInput) { return this.learning.reviewAssessmentAttempt(actor, id, input); }

  @Post('surveys') @RequirePermissions('learning.survey_manage')
  createSurvey(@CurrentActor() actor: ActorContext, @Body() input: SurveyInput) { return this.learning.createSurvey(actor, input); }
  @Get('surveys') @RequirePermissions('learning.survey_manage')
  surveys(@CurrentActor() actor: ActorContext) { return this.learning.listSurveys(actor); }
  @Get('surveys/:id') @RequirePermissions('learning.read')
  survey(@CurrentActor() actor: ActorContext, @Param('id', new ParseUUIDPipe({ version: '4' })) id: string) { return this.learning.getSurvey(actor, id); }
  @Post('surveys/:id/responses') @RequirePermissions('learning.read')
  surveyResponse(@CurrentActor() actor: ActorContext, @Param('id', new ParseUUIDPipe({ version: '4' })) id: string, @Body() input: SurveyResponseInput) { return this.learning.submitSurvey(actor, id, input); }
  @Get('surveys/:id/results') @RequirePermissions('learning.analytics.read')
  surveyResults(@CurrentActor() actor: ActorContext, @Param('id', new ParseUUIDPipe({ version: '4' })) id: string) { return this.learning.surveyResults(actor, id); }

  @Post('trainer-notes') @RequirePermissions('learning.trainer_notes.write')
  addTrainerNote(@CurrentActor() actor: ActorContext, @Body() input: TrainerNoteInput) { return this.learning.addTrainerNote(actor, input); }
  @Get('employees/:employeeId/trainer-notes') @RequirePermissions('learning.trainer_notes.read')
  trainerNotes(@CurrentActor() actor: ActorContext, @Param('employeeId', new ParseUUIDPipe({ version: '4' })) employeeId: string) { return this.learning.listTrainerNotes(actor, employeeId); }
  @Get('analytics') @RequirePermissions('learning.analytics.read')
  analytics(@CurrentActor() actor: ActorContext, @Query() query: LearningAnalyticsQuery) { return this.learning.analytics(actor, query); }
  @Get('exports/records.csv') @Header('Content-Type', 'text/csv; charset=utf-8') @Header('Content-Disposition', 'attachment; filename="learning-records.csv"') @RequirePermissions('learning.analytics.read')
  async exportLearningRecords(@CurrentActor() actor: ActorContext, @Query('from') from?: string, @Query('to') to?: string) {
    return new StreamableFile(Buffer.from(await this.learning.exportLearningRecordsCsv(actor, from, to), 'utf8'));
  }
  @Get('exports/xapi.json') @Header('Content-Type', 'application/json; charset=utf-8') @Header('Content-Disposition', 'attachment; filename="learning-statements-xapi.json"') @RequirePermissions('learning.analytics.read')
  async exportXapi(@CurrentActor() actor: ActorContext, @Query('from') from?: string, @Query('to') to?: string) {
    return new StreamableFile(Buffer.from(await this.learning.exportXapiStatements(actor, from, to), 'utf8'));
  }
}
